package updater

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type ServiceOptions struct {
	Docker           DockerRuntime
	DataDir          string
	ContainerRef     string
	ContainerDataDir string
	HostInstallDir   string
	HostComposeFile  string
	HostDataDir      string
	ComposeProject   string
	Logger           *slog.Logger
	Now              func() time.Time
	Database         DatabaseBackupper
	DatabasePath     string
	CurrentVersion   string
}

type DatabaseBackupper interface {
	BackupTo(context.Context, string) error
}

type Service struct {
	docker         DockerRuntime
	store          *StateStore
	applyStore     *ApplyStateStore
	detect         DetectOptions
	logger         *slog.Logger
	now            func() time.Time
	mu             sync.Mutex
	dataDir        string
	databasePath   string
	database       DatabaseBackupper
	currentVersion string
}

func NewService(opts ServiceOptions) *Service {
	docker := opts.Docker
	if docker == nil {
		docker = NewDockerCLI()
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	dataDir := strings.TrimSpace(opts.DataDir)
	if dataDir == "" {
		dataDir = "/data"
	}
	return &Service{
		docker:     docker,
		store:      NewStateStore(filepath.Join(dataDir, "updater", "status.json")),
		applyStore: NewApplyStateStore(filepath.Join(dataDir, "updater", "apply-status.json")),
		detect: DetectOptions{
			ContainerRef: opts.ContainerRef, ContainerDataDir: opts.ContainerDataDir,
			HostInstallDir: opts.HostInstallDir, HostComposeFile: opts.HostComposeFile,
			HostDataDir: opts.HostDataDir, ComposeProject: opts.ComposeProject,
		},
		logger:         logger,
		now:            now,
		dataDir:        dataDir,
		databasePath:   filepath.Clean(opts.DatabasePath),
		database:       opts.Database,
		currentVersion: opts.CurrentVersion,
	}
}

// CutoverInProgress stays independent of the service mutex so status probes
// and normal reads can proceed during shutdown and startup.
func (s *Service) CutoverInProgress() bool {
	// Even a logged-out administrator needs to recover after a helper exit.
	// ApplyStatus only probes an old record and cannot take a live helper's lease.
	state, err := s.ApplyStatus()
	if err != nil {
		return !errors.Is(err, ErrNoApplyStatus)
	}
	switch state.Phase {
	case PhaseRecreating, PhaseWaitingHealth, PhaseRollingBack:
		return true
	}
	return false
}

// ReconcileCompletedImageCleanup lets a newly started Panel finish the image
// cleanup for an upgrade whose helper came from the previous release. The old
// helper can recreate and verify the new Panel, but cannot contain cleanup
// logic introduced by that new release.
func (s *Service) ReconcileCompletedImageCleanup(ctx context.Context, currentVersion string) {
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		done, err := s.reconcileCompletedImageCleanupOnce(ctx, currentVersion, ExecDocker{})
		if err != nil {
			s.logger.Warn("failed to reconcile completed panel image cleanup", "error", err)
			return
		}
		if done {
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *Service) reconcileCompletedImageCleanupOnce(ctx context.Context, currentVersion string, executor ApplyExecutor) (bool, error) {
	status, err := s.ApplyStatus()
	if err != nil {
		if errors.Is(err, ErrNoApplyStatus) {
			return true, nil
		}
		return true, err
	}
	current, normalizeErr := NormalizeTargetVersion(currentVersion)
	if normalizeErr != nil || status.ToVersion != current {
		return true, nil
	}
	if status.CleanupCompleted {
		return true, nil
	}
	if status.Phase != PhaseSucceeded {
		if IsActiveApplyPhase(status.Phase) {
			return false, nil
		}
		return true, nil
	}
	if status.OriginalImage == "" || status.OriginalDigest == "" || status.SelectedImage == "" || status.SelectedDigest == "" {
		return true, errors.New("completed panel update is missing image cleanup metadata")
	}
	original := status
	status.Logs = append([]LogEntry{}, original.Logs...)
	cleanupPanelImages(ctx, executor, status.OriginalImage, status.OriginalDigest, status.SelectedImage, status.SelectedDigest, &status)
	status.CleanupCompleted = true
	status.UpdatedAt = s.now().UTC()
	_, err = s.applyStore.CompareAndSwap(original, status)
	return true, err
}

func (s *Service) StartApply(ctx context.Context, currentVersion, latestVersion string) (ApplyStatus, error) {
	return s.StartApplyRequest(ctx, currentVersion, latestVersion, "")
}

func (s *Service) StartApplyRequest(ctx context.Context, currentVersion, latestVersion, requestID string) (ApplyStatus, error) {
	if requestID != "" {
		if _, err := hex.DecodeString(requestID); len(requestID) != 32 || err != nil {
			return ApplyStatus{}, ValidationError{Code: "invalid_update_request_id", Message: "升级请求标识不合法"}
		}
	}
	return s.startApply(ctx, currentVersion, latestVersion, "", nil, requestID)
}

func (s *Service) StartApplyPinned(ctx context.Context, currentVersion string, target PanelTarget, operationID string) (ApplyStatus, error) {
	if !target.Valid() || !regexpFullStackOperation.MatchString(operationID) {
		return ApplyStatus{}, ValidationError{Code: "full_stack_authorization_invalid", Message: "全栈升级授权或目标身份无效"}
	}
	s.mu.Lock()
	existing, existingErr := s.ApplyStatus()
	s.mu.Unlock()
	if existingErr == nil && existing.OperationID == operationID {
		if existing.PinnedTarget == nil || !existing.PinnedTarget.SameContent(target) {
			return ApplyStatus{}, ValidationError{Code: "full_stack_target_changed", Message: "同一授权不能替换 Panel 目标"}
		}
		return existing, nil
	}
	observed, err := s.PreparedPanelTarget(ctx, currentVersion, target.Version)
	if err != nil || !observed.SameContent(target) {
		return ApplyStatus{}, ValidationError{Code: "full_stack_target_changed", Message: "Panel 目标已变化，请重新预检并确认"}
	}
	return s.startApply(ctx, currentVersion, target.Version, operationID, &target, "")
}

func (s *Service) startApply(ctx context.Context, currentVersion, latestVersion, operationID string, pinned *PanelTarget, requestID string) (ApplyStatus, error) {
	if err := validateUpgradeTransition(currentVersion, latestVersion); err != nil {
		return ApplyStatus{}, err
	}
	if s.currentVersion != "" {
		if err := BridgeReady(s.dataDir, currentVersion); err != nil {
			return ApplyStatus{}, err
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	lease, err := dispatchLease(s.applyStore.Path())
	if err != nil {
		return ApplyStatus{}, err
	}
	defer lease.Close()
	existing, readErr := s.applyStore.Read()
	if readErr != nil && !errors.Is(readErr, ErrNoApplyStatus) {
		return ApplyStatus{}, readErr
	}
	existing, err = s.reconcileApply(ctx, currentVersion, existing)
	if err != nil {
		return existing, err
	}
	if requestID != "" && existing.RequestID == requestID {
		from, _ := NormalizeTargetVersion(currentVersion)
		to, _ := NormalizeTargetVersion(latestVersion)
		if existing.FromVersion != from || existing.ToVersion != to {
			return ApplyStatus{}, ValidationError{Code: "update_request_mismatch", Message: "同一请求不能更换升级目标"}
		}
		return existing, nil
	}
	if existing.Phase == PhaseRollbackFailed && existing.ErrorCode == "helper_recovery_required" {
		return existing, ValidationError{Code: existing.ErrorCode, Message: existing.Error}
	}
	if IsActiveApplyPhase(existing.Phase) {
		if operationID != "" && existing.OperationID == operationID && existing.PinnedTarget != nil && pinned != nil && existing.PinnedTarget.SameContent(*pinned) {
			return existing, nil
		}
		return existing, ValidationError{Code: CodeUpdateInProgress, Message: "已有面板升级任务正在执行"}
	}
	comparison, err := CompareStableVersions(currentVersion, latestVersion)
	if err != nil {
		return ApplyStatus{}, ValidationError{Code: CodeInvalidTargetVersion, Message: "当前版本或目标版本不是可升级的正式版本"}
	}
	if comparison >= 0 {
		return ApplyStatus{}, ValidationError{Code: CodeUpdateNotAvailable, Message: "目标版本必须高于当前版本"}
	}
	fromVersion, _ := NormalizeTargetVersion(currentVersion)
	toVersion, _ := NormalizeTargetVersion(latestVersion)
	now := s.now().UTC()
	status := ApplyStatus{
		OperationID: operationID, PinnedTarget: pinned,
		RequestID: requestID,
		UpdateID:  newDryRunID(), Phase: PhaseChecking, Progress: 5,
		FromVersion: fromVersion, ToVersion: toVersion, Logs: []LogEntry{}, StartedAt: now, UpdatedAt: now,
	}
	status.Logs = append(status.Logs, LogEntry{At: now, Level: "info", Message: "正在验证升级目标和部署能力"})
	if err := s.applyStore.Write(status); err != nil {
		return ApplyStatus{}, err
	}
	capability := s.Capability(ctx)
	if !capability.Supported {
		return s.abortBeforeHelper(status, capability.Code, capability.Reason), ValidationError{Code: capability.Code, Message: capability.Reason}
	}
	status.OriginalImage = capability.CurrentImage
	digest, err := s.docker.ImageDigest(ctx, capability.CurrentImage)
	if err != nil || digest == "" || (capability.currentImageID != "" && capability.currentImageID != digest) {
		aborted := s.abortBeforeHelper(status, "original_digest_unavailable", "当前镜像标签与运行中的面板内容不一致，或无法确认原镜像 ID")
		return aborted, ValidationError{Code: aborted.ErrorCode, Message: aborted.Error}
	}
	status.OriginalDigest = digest
	dbRelative, err := filepath.Rel(s.dataDir, s.databasePath)
	if err != nil || dbRelative == "." || filepath.IsAbs(dbRelative) || strings.HasPrefix(filepath.Clean(dbRelative), "..") {
		aborted := s.abortBeforeHelper(status, CodeDatabaseBackupFailed, "面板数据库不在可验证的数据目录内")
		return aborted, ValidationError{Code: aborted.ErrorCode, Message: aborted.Error}
	}
	backupDir := filepath.Join(s.dataDir, "updater", "backups", status.UpdateID)
	if err := os.MkdirAll(backupDir, 0o700); err != nil {
		aborted := s.abortBeforeHelper(status, CodeDatabaseBackupFailed, "无法创建升级备份目录")
		return aborted, ValidationError{Code: aborted.ErrorCode, Message: aborted.Error}
	}
	_ = os.Chmod(backupDir, 0o700)
	status.Phase, status.Progress, status.UpdatedAt = PhaseBackingUp, 15, s.now().UTC()
	status.Logs = append(status.Logs, LogEntry{At: status.UpdatedAt, Level: "info", Message: "正在创建 SQLite 一致性在线备份"})
	if err := s.applyStore.Write(status); err != nil {
		return ApplyStatus{}, err
	}
	if s.database == nil || s.database.BackupTo(ctx, filepath.Join(backupDir, "panel.db")) != nil {
		aborted := s.abortBeforeHelper(status, CodeDatabaseBackupFailed, "数据库一致性备份失败，升级已取消")
		return aborted, ValidationError{Code: aborted.ErrorCode, Message: aborted.Error}
	}
	status.Logs = append(status.Logs, LogEntry{At: s.now().UTC(), Level: "info", Message: "数据库一致性备份完成，正在移交独立 updater helper"})
	if err := s.applyStore.Write(status); err != nil {
		return ApplyStatus{}, err
	}
	spec := ApplyHelperSpec{
		Name: "anxi-panel-updater-apply-" + status.UpdateID, RuntimeImage: capability.CurrentImage,
		FromVersion: fromVersion, TargetVersion: toVersion, OriginalDigest: digest,
		CurrentContainer: capability.CurrentContainer, ComposeProject: capability.ComposeProject, ComposeService: capability.ComposeService,
		HostInstallDir: capability.InstallDir, HostComposeFile: capability.ComposeFile,
		DataMount: capability.DataMount, StateFile: "/data/updater/apply-status.json",
		BackupDir: "/data/updater/backups/" + status.UpdateID, DatabaseRelativePath: filepath.ToSlash(dbRelative),
		Conversion: capability.ConversionRequired,
	}
	// docker run --detach can succeed after a client disconnect or timeout.
	// The persisted reservation remains authoritative until a verified exit.
	launch, cancel := context.WithTimeout(context.WithoutCancel(ctx), 35*time.Second)
	err = s.docker.StartApplyHelper(launch, spec)
	cancel()
	if err != nil {
		s.logger.Warn("panel updater launch acknowledgement lost", "update", status.UpdateID, "error", err)
		if latest, readErr := s.applyStore.Read(); readErr == nil && latest.UpdateID == status.UpdateID && latest.Phase != PhaseBackingUp {
			return latest, nil
		}
		running, probeErr := s.helperPresent(context.WithoutCancel(ctx), "apply", status.UpdateID)
		if probeErr != nil || !running {
			pending := status
			pending.Logs = append(append([]LogEntry{}, status.Logs...), LogEntry{At: s.now().UTC(), Level: "warn", Message: "尚未确认升级进程是否启动，正在核对本次任务。请勿重复提交。"})
			_, _ = s.applyStore.CompareAndSwap(status, pending)
		}
	}
	if latest, readErr := s.applyStore.Read(); readErr == nil && latest.UpdateID == status.UpdateID {
		return latest, nil
	}
	return status, nil
}

func (s *Service) abortBeforeHelper(status ApplyStatus, code, message string) ApplyStatus {
	finished := s.now().UTC()
	status.Phase, status.Progress, status.ErrorCode, status.Error = PhaseFailedRolledBack, 100, code, message
	status.Result = "升级在修改部署前中止，原面板保持不变"
	status.UpdatedAt, status.FinishedAt = finished, &finished
	status.Logs = append(status.Logs, LogEntry{At: finished, Level: "error", Message: message})
	_ = s.applyStore.Write(status)
	return status
}

func (s *Service) Capability(ctx context.Context) Capability {
	return DetectCapability(ctx, s.docker, s.detect)
}

func (s *Service) StartDryRun(ctx context.Context, targetVersion string) (DryRunStatus, error) {
	if s.currentVersion != "" {
		if err := validateUpgradeTransition(s.currentVersion, targetVersion); err != nil {
			return DryRunStatus{}, err
		}
		if err := BridgeReady(s.dataDir, s.currentVersion); err != nil {
			return DryRunStatus{}, err
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	normalized, err := NormalizeTargetVersion(targetVersion)
	if err != nil {
		return DryRunStatus{}, ValidationError{Code: CodeInvalidTargetVersion, Message: err.Error()}
	}
	lease, err := dispatchLease(s.store.Path())
	if err != nil {
		return DryRunStatus{}, err
	}
	defer lease.Close()
	existing, readErr := s.store.Read()
	if readErr != nil && !errors.Is(readErr, ErrNoDryRunStatus) {
		return DryRunStatus{}, readErr
	}
	existing, err = s.reconcileDryRun(ctx, existing)
	if err != nil {
		return DryRunStatus{}, err
	}
	if activeDryRun(existing) {
		if existing.TargetVersion != normalized {
			return DryRunStatus{}, ValidationError{Code: CodeUpdateInProgress, Message: "另一版本正在预检，请等待当前任务完成"}
		}
		return existing, nil
	}
	capability := s.Capability(ctx)
	now := s.now().UTC()
	status := DryRunStatus{
		ID: newDryRunID(), Phase: "starting", TargetVersion: normalized, Capability: capability,
		Logs: []LogEntry{}, StartedAt: now, UpdatedAt: now,
	}
	if !capability.Supported {
		status.Phase = "unsupported"
		status.ErrorCode = capability.Code
		status.Error = capability.Reason
		status.Logs = append(status.Logs, LogEntry{At: now, Level: "error", Message: capability.Reason})
		status.FinishedAt = &now
		return status, s.store.Write(status)
	}
	if _, err := TrustedImageCandidates(normalized, capability.CurrentImage); err != nil {
		return DryRunStatus{}, ValidationError{Code: CodeImageNotAllowed, Message: err.Error()}
	}
	if capability.ConversionRequired {
		finished := s.now().UTC()
		status.Phase, status.TargetImage = "succeeded", "trusted candidates for "+normalized
		status.UpdatedAt, status.FinishedAt = finished, &finished
		status.Logs = append(status.Logs, LogEntry{At: finished, Level: "info", Message: "部署标准化前置检查通过；独立 helper 将再次核对完整容器配置、拉取目标镜像并执行可回滚切换"})
		if err := s.store.Write(status); err != nil {
			return DryRunStatus{}, err
		}
		return status, nil
	}
	status.Logs = append(status.Logs, LogEntry{At: now, Level: "info", Message: "部署环境识别通过，正在启动独立升级演练 helper"})
	status.Phase = "running"
	if err := s.store.Write(status); err != nil {
		return DryRunStatus{}, err
	}
	spec := HelperSpec{
		Name: "anxi-panel-updater-" + status.ID, RuntimeImage: capability.CurrentImage,
		TargetVersion: normalized, ComposeProject: capability.ComposeProject, ComposeService: capability.ComposeService,
		HostInstallDir: capability.InstallDir, HostComposeFile: capability.ComposeFile,
		DataMount: capability.DataMount, StateFile: "/data/updater/status.json",
	}
	launch, cancel := context.WithTimeout(context.WithoutCancel(ctx), 35*time.Second)
	err = s.docker.StartHelper(launch, spec)
	cancel()
	if err != nil {
		s.logger.Warn("dry run launch acknowledgement lost", "run", status.ID, "error", err)
		// A late helper has to validate the run ID. Do not overwrite its state.
		_, _ = s.helperPresent(context.WithoutCancel(ctx), "dry-run", status.ID)
	}
	if latest, err := s.store.Read(); err == nil {
		return latest, nil
	}
	return status, nil
}

type ValidationError struct{ Code, Message string }

func (e ValidationError) Error() string { return e.Message }

func IsValidationError(err error) (ValidationError, bool) {
	var target ValidationError
	ok := errors.As(err, &target)
	return target, ok
}

func newDryRunID() string {
	var raw [6]byte
	if _, err := rand.Read(raw[:]); err != nil {
		return time.Now().UTC().Format("20060102150405")
	}
	return hex.EncodeToString(raw[:])
}
