package web

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/auth"
	sj "github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/games/stardew_junimo"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/jobs"
	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/storage"
)

type jobsResponse struct {
	Jobs       []jobResponse `json:"jobs"`
	NextBefore string        `json:"nextBefore,omitempty"`
}

type jobDetailResponse struct {
	Job jobResponse `json:"job"`
}

type jobLogsResponse struct {
	Logs       []jobLogResponse `json:"logs"`
	HasEarlier bool             `json:"hasEarlier"`
}

type clearErrorLogsResponse struct {
	OK              bool  `json:"ok"`
	Deleted         int64 `json:"deleted"`
	MessagesCleared int64 `json:"messagesCleared"`
}

type jobResponse struct {
	ID           string  `json:"id"`
	Type         string  `json:"type"`
	DisplayName  *string `json:"displayName,omitempty"`
	Operation    *string `json:"operation,omitempty"`
	Status       string  `json:"status"`
	TargetType   string  `json:"targetType"`
	TargetID     string  `json:"targetId"`
	CreatedBy    *int64  `json:"createdBy"`
	CreatedAt    string  `json:"createdAt"`
	StartedAt    *string `json:"startedAt"`
	FinishedAt   *string `json:"finishedAt"`
	ErrorMessage *string `json:"errorMessage"`
	UpdatedAt    string  `json:"updatedAt"`
}

type jobLogResponse struct {
	ID        int64  `json:"id"`
	JobID     string `json:"jobId"`
	Level     string `json:"level"`
	Message   string `json:"message"`
	CreatedAt string `json:"createdAt"`
	Sequence  int64  `json:"sequence"`
}

func (s *server) handleJobs(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodDelete {
		s.handleClearJobs(w, r)
		return
	}
	if r.Method != http.MethodGet {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
		return
	}
	session, ok := s.requireAuth(w, r)
	if !ok {
		return
	}
	const historyLimit = 50
	jobsList, err := s.jobs.List(r.Context(), storage.ListJobsFilter{
		UserID:     session.User.ID,
		IsAdmin:    session.User.Role == auth.RoleAdmin,
		Limit:      historyLimit + 1,
		InstanceID: strings.TrimSpace(r.URL.Query().Get("instanceId")),
		BeforeID:   strings.TrimSpace(r.URL.Query().Get("before")),
	})
	if err != nil {
		s.logger.Error("failed to list jobs", "error", err)
		writeError(w, http.StatusInternalServerError, "internal_error", "服务器内部错误")
		return
	}
	response := jobsResponse{Jobs: make([]jobResponse, 0, len(jobsList))}
	historyCount, lastHistory := 0, ""
	for _, job := range jobsList {
		if isTerminalJobStatus(job.Status) {
			if historyCount == historyLimit {
				response.NextBefore = lastHistory
				continue
			}
			historyCount++
			lastHistory = job.ID
		}
		response.Jobs = append(response.Jobs, makeJobResponse(job))
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *server) handleClearJobErrorLogs(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodDelete {
		writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
		return
	}
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	deleted, messagesCleared, err := s.jobs.ClearErrorLogs(r.Context())
	if err != nil {
		s.logger.Error("failed to clear job error logs", "error", err)
		writeError(w, http.StatusInternalServerError, "internal_error", "服务器内部错误")
		return
	}
	actorID := session.User.ID
	if err := s.store.CreateAuditLog(r.Context(), storage.AuditLogParams{
		ActorUserID: &actorID,
		Action:      "job_error_logs_cleared",
		TargetType:  "jobs",
		TargetID:    "error_logs",
		Metadata:    fmt.Sprintf(`{"deleted":%d,"messagesCleared":%d}`, deleted, messagesCleared),
		IPAddress:   remoteIP(r),
		UserAgent:   userAgent(r),
	}); err != nil {
		s.logger.Error("failed to write job error logs clear audit", "error", err)
	}
	writeJSON(w, http.StatusOK, clearErrorLogsResponse{OK: true, Deleted: deleted, MessagesCleared: messagesCleared})
}

func (s *server) handleClearJobs(w http.ResponseWriter, r *http.Request) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	if err := s.prepareSaveImportsForJobClear(r.Context()); err != nil {
		if _, typed := sj.AsImportTransactionError(err); typed {
			writeSaveImportSubmitError(w, err)
			return
		}
		s.logger.Error("failed to verify save imports before clearing jobs", "error", err)
		writeError(w, http.StatusInternalServerError, "internal_error", "服务器内部错误")
		return
	}
	count, err := s.jobs.Clear(r.Context())
	if err != nil {
		if errors.Is(err, storage.ErrActiveJobsExist) {
			writeError(w, http.StatusConflict, "active_jobs_exist", "还有任务正在进行，不能清空任务中心")
			return
		}
		s.logger.Error("failed to clear jobs", "error", err)
		writeError(w, http.StatusInternalServerError, "internal_error", "服务器内部错误")
		return
	}
	actorID := session.User.ID
	if err := s.store.CreateAuditLog(r.Context(), storage.AuditLogParams{
		ActorUserID: &actorID,
		Action:      "jobs_cleared",
		TargetType:  "jobs",
		TargetID:    "all",
		Metadata:    fmt.Sprintf(`{"count":%d}`, count),
		IPAddress:   remoteIP(r),
		UserAgent:   userAgent(r),
	}); err != nil {
		s.logger.Error("failed to write jobs clear audit", "error", err)
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deleted": count})
}

// prepareSaveImportsForJobClear keeps the task-center action from deleting the
// only terminal-job proof still needed by a durable import journal. Recoverable
// failed imports are converged first; ambiguous or submitted imports retain
// their job rows and fail closed for explicit recovery.
func (s *server) prepareSaveImportsForJobClear(ctx context.Context) error {
	if s.store == nil {
		return nil
	}
	instances, err := s.store.ListInstances(ctx)
	if err != nil {
		return err
	}
	for _, instance := range instances {
		if instance.DriverID != sj.DriverID {
			continue
		}
		if _, err := s.autoRecoverSafeFailedSaveImport(ctx, instance); err != nil {
			return err
		}
		unfinished, err := sj.HasUnfinishedImportTransaction(instance.DataDir)
		if err != nil {
			return &sj.ImportTransactionError{Code: sj.ImportErrorRecoveryRequired, Message: "save import recovery state cannot be inspected before clearing jobs", Cause: err}
		}
		if unfinished {
			return &sj.ImportTransactionError{Code: sj.ImportErrorRecoveryRequired, Message: "save import recovery evidence must be retained before clearing jobs"}
		}
	}
	return nil
}

func (s *server) handleJobByID(w http.ResponseWriter, r *http.Request) {
	value := strings.TrimPrefix(r.URL.Path, "/api/jobs/")
	parts := strings.Split(value, "/")
	if len(parts) == 0 || parts[0] == "" {
		writeError(w, http.StatusNotFound, "not_found", "resource not found")
		return
	}
	jobID := parts[0]
	if len(parts) == 1 {
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleJobDetail(w, r, jobID)
		return
	}
	if len(parts) != 2 {
		writeError(w, http.StatusNotFound, "not_found", "resource not found")
		return
	}
	switch parts[1] {
	case "logs":
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleJobLogs(w, r, jobID)
	case "stream":
		if r.Method != http.MethodGet {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleJobStream(w, r, jobID)
	case "cancel":
		if r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, "method_not_allowed", "method not allowed")
			return
		}
		s.handleCancelJob(w, r, jobID)
	default:
		writeError(w, http.StatusNotFound, "not_found", "resource not found")
	}
}

func (s *server) handleJobDetail(w http.ResponseWriter, r *http.Request, jobID string) {
	session, job, ok := s.loadReadableJob(w, r, jobID)
	_ = session
	if !ok {
		return
	}
	writeJSON(w, http.StatusOK, jobDetailResponse{Job: makeJobResponse(job)})
}

func (s *server) handleJobLogs(w http.ResponseWriter, r *http.Request, jobID string) {
	_, _, ok := s.loadReadableJob(w, r, jobID)
	if !ok {
		return
	}
	after, ok := parseOptionalIntQuery(w, r, "after", 0)
	if !ok {
		return
	}
	limit, ok := parseOptionalIntQuery(w, r, "limit", 200)
	if !ok {
		return
	}
	if limit > 1000 {
		limit = 1000
	}
	latest, ok := parseOptionalBoolQuery(w, r, "latest", false)
	if !ok {
		return
	}
	var (
		logs       []storage.JobLog
		hasEarlier bool
		err        error
	)
	if latest {
		logs, hasEarlier, err = s.jobs.LatestLogs(r.Context(), jobID, int(limit))
	} else {
		logs, err = s.jobs.Logs(r.Context(), jobID, after, int(limit))
	}
	if err != nil {
		s.logger.Error("failed to list job logs", "job_id", jobID, "error", err)
		writeError(w, http.StatusInternalServerError, "internal_error", "服务器内部错误")
		return
	}
	response := jobLogsResponse{
		Logs:       make([]jobLogResponse, 0, len(logs)),
		HasEarlier: hasEarlier,
	}
	for _, logLine := range logs {
		response.Logs = append(response.Logs, makeJobLogResponse(logLine))
	}
	writeJSON(w, http.StatusOK, response)
}

func (s *server) handleTestJob(w http.ResponseWriter, r *http.Request, shouldFail bool) {
	session, ok := s.requireAdmin(w, r)
	if !ok {
		return
	}
	jobType := "test"
	if shouldFail {
		jobType = "test_fail"
	}
	job, err := s.jobs.Start(r.Context(), jobs.Spec{
		Type:       jobType,
		TargetType: "instance",
		TargetID:   storage.DefaultInstanceID,
		CreatedBy:  session.User.ID,
		Timeout:    15 * time.Second,
		Run: func(ctx context.Context, jobContext *jobs.Context) error {
			for i := 1; i <= 5; i++ {
				select {
				case <-ctx.Done():
					return ctx.Err()
				case <-time.After(time.Second):
				}
				if shouldFail && i == 4 {
					_, _ = jobContext.Warn(ctx, "模拟失败任务即将返回错误。")
					_, _ = jobContext.Error(ctx, "模拟失败任务触发预期错误。")
					return errors.New("模拟失败任务已失败")
				}
				_, _ = jobContext.Info(ctx, fmt.Sprintf("模拟任务进度 %d/5", i))
			}
			return nil
		},
	})
	if err != nil {
		s.logger.Error("failed to start test job", "error", err)
		writeError(w, http.StatusInternalServerError, "internal_error", "服务器内部错误")
		return
	}
	actorID := session.User.ID
	if err := s.store.CreateAuditLog(r.Context(), storage.AuditLogParams{
		ActorUserID: &actorID,
		Action:      "job_created",
		TargetType:  "job",
		TargetID:    job.ID,
		Metadata:    `{"type":"` + jobType + `"}`,
		IPAddress:   remoteIP(r),
		UserAgent:   userAgent(r),
	}); err != nil {
		s.logger.Error("failed to write job audit", "job_id", job.ID, "error", err)
	}
	writeJSON(w, http.StatusAccepted, jobDetailResponse{Job: makeJobResponse(job)})
}

func (s *server) handleCancelJob(w http.ResponseWriter, r *http.Request, jobID string) {
	_, _, ok := s.loadReadableJob(w, r, jobID)
	if !ok {
		return
	}
	writeError(w, http.StatusNotImplemented, "not_implemented", "任务取消机制将在后续里程碑接入")
}

func (s *server) handleJobStream(w http.ResponseWriter, r *http.Request, jobID string) {
	_, _, ok := s.loadReadableJob(w, r, jobID)
	if !ok {
		return
	}
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, "stream_not_supported", "streaming is not supported")
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")

	after := int64(0)
	if lastEventID := strings.TrimSpace(r.Header.Get("Last-Event-ID")); lastEventID != "" {
		if parsed, err := strconv.ParseInt(lastEventID, 10, 64); err == nil && parsed > 0 {
			after = parsed
		}
	}
	if queryAfter := strings.TrimSpace(r.URL.Query().Get("after")); queryAfter != "" {
		if parsed, err := strconv.ParseInt(queryAfter, 10, 64); err == nil && parsed > after {
			after = parsed
		}
	}

	// The bounded channel is a wake-up signal. SQLite orders the log and
	// retains terminal state even if a slow reader loses the finished event.
	events, unsubscribe := s.jobs.Subscribe(jobID)
	defer unsubscribe()
	ctx := r.Context()
	replay := func() bool {
		const pageSize = 1000
		for {
			logs, err := s.jobs.Logs(ctx, jobID, after, pageSize)
			if err != nil {
				if ctx.Err() == nil {
					s.logger.Error("failed to replay job logs", "job_id", jobID, "error", err)
				}
				return false
			}
			for _, logLine := range logs {
				if ctx.Err() != nil || !writeSSE(w, "log", strconv.FormatInt(logLine.Sequence, 10), makeJobLogResponse(logLine)) {
					return false
				}
				after = logLine.Sequence
			}
			if len(logs) < pageSize {
				return true
			}
			flusher.Flush()
		}
	}
	heartbeat := time.NewTicker(15 * time.Second)
	defer heartbeat.Stop()
	for {
		if !replay() {
			return
		}
		flusher.Flush()
		job, err := s.jobs.Get(ctx, jobID)
		if err != nil {
			return
		}
		if isTerminalJobStatus(job.Status) {
			// The final append may have committed while the replay was flushing.
			if replay() {
				writeSSE(w, "finished", "", makeJobResponse(job))
				flusher.Flush()
			}
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-heartbeat.C:
			if !writeSSE(w, "ping", "", map[string]bool{"ok": true}) {
				return
			}
		case _, open := <-events:
			if !open {
				return
			}
			// Coalesce only notifications already queued. A concurrent append
			// after this point can still wake the next iteration.
			for n := len(events); n > 0; n-- {
				<-events
			}
		}
	}
}

func (s *server) loadReadableJob(w http.ResponseWriter, r *http.Request, jobID string) (currentSession, storage.Job, bool) {
	session, ok := s.requireAuth(w, r)
	if !ok {
		return currentSession{}, storage.Job{}, false
	}
	job, err := s.jobs.Get(r.Context(), jobID)
	if err != nil {
		if errors.Is(err, storage.ErrNotFound) {
			writeError(w, http.StatusNotFound, "job_not_found", "任务不存在")
			return currentSession{}, storage.Job{}, false
		}
		s.logger.Error("failed to load job", "job_id", jobID, "error", err)
		writeError(w, http.StatusInternalServerError, "internal_error", "服务器内部错误")
		return currentSession{}, storage.Job{}, false
	}
	if session.User.Role != auth.RoleAdmin && (!job.CreatedBy.Valid || job.CreatedBy.Int64 != session.User.ID) {
		writeError(w, http.StatusForbidden, "forbidden", "没有权限查看该任务")
		return currentSession{}, storage.Job{}, false
	}
	return session, job, true
}

func writeSSE(w http.ResponseWriter, event string, id string, payload any) bool {
	data, err := json.Marshal(payload)
	if err != nil {
		return false
	}
	if id != "" {
		if _, err := fmt.Fprintf(w, "id: %s\n", id); err != nil {
			return false
		}
	}
	_, err = fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, data)
	return err == nil
}

func parseOptionalIntQuery(w http.ResponseWriter, r *http.Request, key string, fallback int64) (int64, bool) {
	value := strings.TrimSpace(r.URL.Query().Get(key))
	if value == "" {
		return fallback, true
	}
	parsed, err := strconv.ParseInt(value, 10, 64)
	if err != nil || parsed < 0 {
		writeError(w, http.StatusBadRequest, "invalid_query", "query parameter must be a non-negative integer")
		return 0, false
	}
	return parsed, true
}

func parseOptionalBoolQuery(w http.ResponseWriter, r *http.Request, key string, fallback bool) (bool, bool) {
	value := strings.TrimSpace(r.URL.Query().Get(key))
	if value == "" {
		return fallback, true
	}
	parsed, err := strconv.ParseBool(value)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid_query", "query parameter must be a boolean")
		return false, false
	}
	return parsed, true
}

func makeJobResponse(job storage.Job) jobResponse {
	return jobResponse{
		ID:           job.ID,
		Type:         job.Type,
		DisplayName:  nullableString(job.DisplayName),
		Operation:    safeLifecycleJobOperation(job),
		Status:       job.Status,
		TargetType:   job.TargetType,
		TargetID:     job.TargetID,
		CreatedBy:    nullableInt64(job.CreatedBy),
		CreatedAt:    job.CreatedAt,
		StartedAt:    nullableString(job.StartedAt),
		FinishedAt:   nullableString(job.FinishedAt),
		ErrorMessage: nullableString(job.ErrorMessage),
		UpdatedAt:    job.UpdatedAt,
	}
}

func safeLifecycleJobOperation(job storage.Job) *string {
	if job.Type != "stardew_lifecycle" || !job.Payload.Valid {
		return nil
	}
	var payload struct {
		Operation string `json:"operation"`
	}
	if json.Unmarshal([]byte(job.Payload.String), &payload) != nil {
		return nil
	}
	switch payload.Operation {
	case "start", "stop", "restart", "restore_restart", "new_game", "new_game_rollback":
		operation := payload.Operation
		return &operation
	default:
		return nil
	}
}

func makeJobLogResponse(logLine storage.JobLog) jobLogResponse {
	return jobLogResponse{
		ID:        logLine.ID,
		JobID:     logLine.JobID,
		Level:     logLine.Level,
		Message:   logLine.Message,
		CreatedAt: logLine.CreatedAt,
		Sequence:  logLine.Sequence,
	}
}

func nullableInt64(value sql.NullInt64) *int64 {
	if !value.Valid {
		return nil
	}
	return &value.Int64
}

func nullableString(value sql.NullString) *string {
	if !value.Valid {
		return nil
	}
	return &value.String
}

func isTerminalJobStatus(status string) bool {
	return status == storage.JobStatusSucceeded || status == storage.JobStatusFailed || status == storage.JobStatusCanceled
}
