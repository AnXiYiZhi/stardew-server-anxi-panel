package jobs

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	sjconfig "github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/stardew_junimo/config"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/storage"
)

const defaultJobTimeout = 30 * time.Minute

const (
	stardewSteamAuthJobType              = "stardew_steam_auth"
	stardewSteamAuthPayloadSchemaVersion = 1
)

type stardewSteamAuthRecoveryPayload struct {
	SchemaVersion     int    `json:"schemaVersion"`
	State             string `json:"state"`
	StateMessage      string `json:"stateMessage"`
	StateMessageValid bool   `json:"stateMessageValid"`
	DriverPhase       string `json:"driverPhase"`
	DriverPayload     string `json:"driverPayload"`
}

type Manager struct {
	store         *storage.Store
	logger        *slog.Logger
	beginMutation func() (func(), error)

	mu          sync.Mutex
	cancels     map[string]context.CancelFunc
	subscribers map[string]map[chan Event]struct{}
}

func NewManager(store *storage.Store, logger *slog.Logger) *Manager {
	return NewGuardedManager(store, logger, nil)
}

// NewGuardedManager keeps a write lease from creation through terminal
// persistence, including the time after the HTTP request has returned.
func NewGuardedManager(store *storage.Store, logger *slog.Logger, beginMutation func() (func(), error)) *Manager {
	if logger == nil {
		logger = slog.Default()
	}
	return &Manager{
		store:         store,
		logger:        logger,
		beginMutation: beginMutation,
		cancels:       map[string]context.CancelFunc{},
		subscribers:   map[string]map[chan Event]struct{}{},
	}
}

func (m *Manager) RecoverInterruptedJobs(ctx context.Context) error {
	interrupted, err := m.store.ListInterruptedJobs(ctx)
	if err != nil {
		return err
	}
	const message = "面板重启前任务未完成，已标记为失败。"
	// An interrupted install still owns its state while its job is active. Mark
	// the instance before terminalizing the jobs so the same owner check used by
	// normal runners also protects recovery from stale historical jobs.
	for _, job := range interrupted {
		if job.TargetType != "instance" || job.TargetID == "" {
			continue
		}
		switch job.Type {
		case "stardew_install":
			m.markInterruptedInstallInstance(ctx, job, message)
		case stardewSteamAuthJobType:
			m.recoverInterruptedSteamAuthInstance(ctx, job)
		}
	}
	count, err := m.store.FailInterruptedJobs(ctx, message)
	if err != nil {
		return err
	}
	for _, job := range interrupted {
		if _, err := m.store.AppendJobLog(ctx, job.ID, storage.JobLogLevelError, message); err != nil {
			m.logger.Error("failed to append interrupted job log", "job_id", job.ID, "error", err)
		}
	}
	if count > 0 {
		m.logger.Warn("marked interrupted jobs as failed", "count", count)
	}
	return nil
}

func (m *Manager) recoverInterruptedSteamAuthInstance(ctx context.Context, job storage.Job) {
	instance, err := m.store.GetInstance(ctx, job.TargetID)
	if err != nil {
		m.logger.Warn("failed to load interrupted Steam authorization instance", "instance", job.TargetID, "job_id", job.ID, "error", err)
		return
	}

	snapshot, err := steamAuthRecoverySnapshot(instance, job.Payload.String)
	if err != nil {
		m.logger.Warn("invalid interrupted Steam authorization recovery snapshot; applying safe fallback", "instance", job.TargetID, "job_id", job.ID, "error", err)
	}
	if _, restoreErr := m.store.RestoreInstanceStateSnapshot(ctx, snapshot); restoreErr != nil {
		m.logger.Warn("failed to restore interrupted Steam authorization base state", "instance", job.TargetID, "job_id", job.ID, "error", restoreErr)
	}
	if sjconfig.SteamAuthLoggedIn(instance.DataDir) {
		if sjconfig.SteamInviteAuthState(instance.DataDir) == sjconfig.SteamInviteAuthStateCleanupPending {
			return
		}
		if authErr := sjconfig.SetSteamInviteAuthState(instance.DataDir, sjconfig.SteamInviteAuthStateReady); authErr != nil {
			m.logger.Warn("failed to preserve completed Steam authorization state", "instance", job.TargetID, "job_id", job.ID, "error", authErr)
		}
		return
	}
	if authErr := sjconfig.SetSteamAuthLoggedIn(instance.DataDir, false); authErr != nil {
		m.logger.Warn("failed to mark incomplete Steam authorization state", "instance", job.TargetID, "job_id", job.ID, "error", authErr)
	}
}

func steamAuthRecoverySnapshot(instance storage.Instance, rawPayload string) (storage.Instance, error) {
	var payload stardewSteamAuthRecoveryPayload
	if err := json.Unmarshal([]byte(rawPayload), &payload); err != nil {
		return steamAuthRecoveryFallback(instance), fmt.Errorf("decode snapshot: %w", err)
	}
	if payload.SchemaVersion != stardewSteamAuthPayloadSchemaVersion {
		return steamAuthRecoveryFallback(instance), fmt.Errorf("unsupported snapshot schema version %d", payload.SchemaVersion)
	}
	if !storage.IsValidInstanceState(payload.State) {
		return steamAuthRecoveryFallback(instance), fmt.Errorf("invalid snapshot state %q", payload.State)
	}

	snapshot := instance
	snapshot.State = payload.State
	snapshot.StateMessage.String = payload.StateMessage
	snapshot.StateMessage.Valid = payload.StateMessageValid
	snapshot.DriverPhase = payload.DriverPhase
	snapshot.DriverPayload = payload.DriverPayload
	return snapshot, nil
}

func steamAuthRecoveryFallback(instance storage.Instance) storage.Instance {
	instance.State = storage.InstanceStateStopped
	instance.StateMessage.String = "Steam 邀请码授权因面板重启中断；基础服务器保持停止，可重新授权或直接使用局域网直连。"
	instance.StateMessage.Valid = true
	instance.DriverPhase = "stopped"
	return instance
}

func (m *Manager) markInterruptedInstallInstance(ctx context.Context, job storage.Job, message string) {
	instance, err := m.store.GetInstance(ctx, job.TargetID)
	if err != nil {
		m.logger.Warn("failed to load interrupted install instance", "instance", job.TargetID, "job_id", job.ID, "error", err)
		return
	}
	if instanceInstalled(instance.State) {
		return
	}
	payload := instance.DriverPayload
	if payload == "" {
		payload = "{}"
	}
	if _, err := m.store.UpdateInstanceStateForActiveJob(ctx, storage.UpdateInstanceStateForActiveJobParams{
		JobID: job.ID,
		UpdateInstanceStateParams: storage.UpdateInstanceStateParams{
			ID:            job.TargetID,
			State:         storage.InstanceStateError,
			StateMessage:  message,
			DriverPhase:   "install_interrupted",
			DriverPayload: payload,
		},
	}); err != nil {
		m.logger.Warn("failed to mark interrupted install instance", "instance", job.TargetID, "job_id", job.ID, "error", err)
	}
}

func instanceInstalled(state string) bool {
	switch state {
	case storage.InstanceStateGameInstalled,
		storage.InstanceStateSaveRequired,
		storage.InstanceStateReadyToStart,
		storage.InstanceStateStarting,
		storage.InstanceStateRunning,
		storage.InstanceStateStopped:
		return true
	default:
		return false
	}
}

func (m *Manager) Start(ctx context.Context, spec Spec) (storage.Job, error) {
	if spec.Type == "" || spec.TargetType == "" || spec.TargetID == "" {
		return storage.Job{}, fmt.Errorf("job type and target are required")
	}
	if spec.Run == nil {
		return storage.Job{}, fmt.Errorf("job runner is required")
	}
	if spec.Exclusive && spec.IdempotencyKey != "" {
		return storage.Job{}, fmt.Errorf("exclusive and idempotent job creation cannot be combined")
	}

	release := func() {}
	if m.beginMutation != nil {
		var err error
		release, err = m.beginMutation()
		if err != nil {
			return storage.Job{}, err
		}
	}
	handedOff := false
	defer func() {
		if !handedOff {
			release()
		}
	}()

	createParams := storage.CreateJobParams{
		Type:           spec.Type,
		DisplayName:    spec.DisplayName,
		TargetType:     spec.TargetType,
		TargetID:       spec.TargetID,
		CreatedBy:      spec.CreatedBy,
		Payload:        spec.Payload,
		IdempotencyKey: spec.IdempotencyKey,
	}
	var job storage.Job
	var err error
	if spec.IdempotencyKey != "" {
		job, err = m.store.CreateIdempotentJob(ctx, createParams)
	} else if spec.Exclusive {
		job, err = m.store.CreateExclusiveJob(ctx, createParams)
	} else {
		job, err = m.store.CreateJob(ctx, createParams)
	}
	if err != nil {
		return storage.Job{}, err
	}
	m.publish(Event{Type: EventJob, Job: &job})
	if spec.BeforeRun != nil {
		if prepareErr := spec.BeforeRun(ctx, job); prepareErr != nil {
			terminalCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			failed, failErr := m.store.FailJob(terminalCtx, job.ID, "job start preparation failed")
			cancel()
			if failErr == nil {
				job = failed
				m.publish(Event{Type: EventJob, Job: &job})
				m.publish(Event{Type: EventFinished, Job: &job})
			}
			return job, &StartPreparationError{Job: job, Cause: prepareErr, TerminalizeError: failErr}
		}
	}

	timeout := spec.Timeout
	if timeout <= 0 {
		timeout = defaultJobTimeout
	}
	runCtx, cancel := context.WithTimeout(context.Background(), timeout)
	m.mu.Lock()
	m.cancels[job.ID] = cancel
	m.mu.Unlock()

	handedOff = true
	go func() {
		defer release()
		m.run(runCtx, cancel, job, spec.Run)
	}()
	return job, nil
}

// StartPreparationError means the durable job row exists, but the caller's
// write-ahead ownership handshake failed before the runner was launched.
type StartPreparationError struct {
	Job              storage.Job
	Cause            error
	TerminalizeError error
}

func (e *StartPreparationError) Error() string {
	if e.TerminalizeError != nil {
		return fmt.Sprintf("prepare job %s before runner start: %v (terminalize: %v)", e.Job.ID, e.Cause, e.TerminalizeError)
	}
	return fmt.Sprintf("prepare job %s before runner start: %v", e.Job.ID, e.Cause)
}

func (e *StartPreparationError) Unwrap() error { return e.Cause }

func (m *Manager) Get(ctx context.Context, id string) (storage.Job, error) {
	return m.store.GetJob(ctx, id)
}

func (m *Manager) GetByIdempotencyKey(ctx context.Context, jobType, targetType, targetID, key string) (storage.Job, error) {
	return m.store.GetJobByIdempotencyKey(ctx, jobType, targetType, targetID, key)
}

func (m *Manager) List(ctx context.Context, filter storage.ListJobsFilter) ([]storage.Job, error) {
	return m.store.ListJobs(ctx, filter)
}

func (m *Manager) Active(ctx context.Context, filter storage.ListActiveJobsFilter) ([]storage.Job, error) {
	return m.store.ListActiveJobs(ctx, filter)
}

func (m *Manager) Clear(ctx context.Context) (int64, error) {
	return m.store.ClearJobs(ctx)
}

func (m *Manager) ClearErrorLogs(ctx context.Context) (int64, int64, error) {
	return m.store.ClearJobErrorLogs(ctx)
}

func (m *Manager) Logs(ctx context.Context, jobID string, afterSequence int64, limit int) ([]storage.JobLog, error) {
	return m.store.ListJobLogs(ctx, jobID, afterSequence, limit)
}

func (m *Manager) LatestLogs(ctx context.Context, jobID string, limit int) ([]storage.JobLog, bool, error) {
	return m.store.ListLatestJobLogs(ctx, jobID, limit)
}

func (m *Manager) AppendLog(ctx context.Context, jobID string, level string, message string) (storage.JobLog, error) {
	logLine, err := m.store.AppendJobLog(ctx, jobID, level, message)
	if err != nil {
		return storage.JobLog{}, err
	}
	m.publish(Event{Type: EventLog, Log: &logLine})
	return logLine, nil
}

func (m *Manager) Subscribe(jobID string) (<-chan Event, func()) {
	ch := make(chan Event, 32)
	m.mu.Lock()
	if m.subscribers[jobID] == nil {
		m.subscribers[jobID] = map[chan Event]struct{}{}
	}
	m.subscribers[jobID][ch] = struct{}{}
	m.mu.Unlock()

	unsubscribe := func() {
		m.mu.Lock()
		if subscribers, ok := m.subscribers[jobID]; ok {
			delete(subscribers, ch)
			if len(subscribers) == 0 {
				delete(m.subscribers, jobID)
			}
		}
		m.mu.Unlock()
		close(ch)
	}
	return ch, unsubscribe
}

func (m *Manager) Cancel(ctx context.Context, jobID string) error {
	m.mu.Lock()
	cancel := m.cancels[jobID]
	m.mu.Unlock()
	if cancel != nil {
		cancel()
		return nil
	}

	job, err := m.store.GetJob(ctx, jobID)
	if err != nil {
		return err
	}
	if job.Status != storage.JobStatusQueued && job.Status != storage.JobStatusRunning {
		return nil
	}
	const message = "任务已取消。"
	_, _ = m.AppendLog(context.Background(), jobID, storage.JobLogLevelWarn, message)
	canceled, err := m.store.CancelJob(context.Background(), jobID, message)
	if err != nil {
		return err
	}
	m.publish(Event{Type: EventFinished, Job: &canceled})
	return nil
}

func (m *Manager) CancelActive(ctx context.Context, filter storage.ListActiveJobsFilter, exceptJobID string) ([]storage.Job, error) {
	active, err := m.store.ListActiveJobs(ctx, filter)
	if err != nil {
		return nil, err
	}
	canceled := make([]storage.Job, 0, len(active))
	for _, job := range active {
		if job.ID == exceptJobID {
			continue
		}
		if err := m.Cancel(ctx, job.ID); err != nil {
			return canceled, err
		}
		canceled = append(canceled, job)
	}
	return canceled, nil
}

func (m *Manager) run(ctx context.Context, cancel context.CancelFunc, job storage.Job, runner Runner) {
	defer cancel()
	defer func() {
		m.mu.Lock()
		delete(m.cancels, job.ID)
		m.mu.Unlock()
	}()

	started, err := m.store.StartJob(ctx, job.ID)
	if err != nil {
		if errors.Is(ctx.Err(), context.Canceled) {
			const message = "任务已取消。"
			_, _ = m.AppendLog(context.Background(), job.ID, storage.JobLogLevelWarn, message)
			canceled, cancelErr := m.store.CancelJob(context.Background(), job.ID, message)
			if cancelErr != nil {
				m.logger.Error("failed to mark queued job canceled", "job_id", job.ID, "error", cancelErr)
				return
			}
			m.publish(Event{Type: EventFinished, Job: &canceled})
			return
		}
		m.logger.Error("failed to start job", "job_id", job.ID, "error", err)
		return
	}
	m.publish(Event{Type: EventJob, Job: &started})
	_, _ = m.AppendLog(ctx, job.ID, storage.JobLogLevelInfo, "任务已开始。")

	defer func() {
		if value := recover(); value != nil {
			const message = "任务执行异常。"
			_, _ = m.AppendLog(context.Background(), job.ID, storage.JobLogLevelError, message)
			failed, err := m.store.FailJob(context.Background(), job.ID, message)
			if err != nil {
				m.logger.Error("failed to mark panicked job failed", "job_id", job.ID, "error", err)
				return
			}
			m.publish(Event{Type: EventFinished, Job: &failed})
		}
	}()

	jobContext := &Context{ID: job.ID, manager: m}
	if err := runner(ctx, jobContext); err != nil {
		message := err.Error()
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			message = "任务超时。"
		} else if errors.Is(ctx.Err(), context.Canceled) {
			message = "任务已取消。"
		}
		if errors.Is(ctx.Err(), context.Canceled) {
			_, _ = m.AppendLog(context.Background(), job.ID, storage.JobLogLevelWarn, message)
			canceled, cancelErr := m.store.CancelJob(context.Background(), job.ID, message)
			if cancelErr != nil {
				m.logger.Error("failed to mark job canceled", "job_id", job.ID, "error", cancelErr)
				return
			}
			m.publish(Event{Type: EventFinished, Job: &canceled})
			return
		}
		_, _ = m.AppendLog(context.Background(), job.ID, storage.JobLogLevelError, message)
		failed, failErr := m.store.FailJob(context.Background(), job.ID, message)
		if failErr != nil {
			m.logger.Error("failed to mark job failed", "job_id", job.ID, "error", failErr)
			return
		}
		m.publish(Event{Type: EventFinished, Job: &failed})
		return
	}

	if errors.Is(ctx.Err(), context.Canceled) {
		const message = "任务已取消。"
		_, _ = m.AppendLog(context.Background(), job.ID, storage.JobLogLevelWarn, message)
		canceled, err := m.store.CancelJob(context.Background(), job.ID, message)
		if err != nil {
			m.logger.Error("failed to mark job canceled", "job_id", job.ID, "error", err)
			return
		}
		m.publish(Event{Type: EventFinished, Job: &canceled})
		return
	}

	_, _ = m.AppendLog(context.Background(), job.ID, storage.JobLogLevelInfo, "任务已完成。")
	finished, err := m.store.FinishJob(context.Background(), job.ID)
	if err != nil {
		m.logger.Error("failed to finish job", "job_id", job.ID, "error", err)
		return
	}
	m.publish(Event{Type: EventFinished, Job: &finished})
}

func (m *Manager) publish(event Event) {
	jobID := ""
	if event.Job != nil {
		jobID = event.Job.ID
	}
	if event.Log != nil {
		jobID = event.Log.JobID
	}
	if jobID == "" {
		return
	}

	m.mu.Lock()
	defer m.mu.Unlock()
	for ch := range m.subscribers[jobID] {
		select {
		case ch <- event:
		default:
			m.logger.Warn("dropping slow job subscriber event", "job_id", jobID)
		}
	}
}
