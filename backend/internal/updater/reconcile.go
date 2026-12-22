package updater

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// Age only schedules a probe. It never authorizes taking over a live
// operation or replaying a Docker command.
const updaterProbeDelay = 2 * time.Minute

type helperInspector interface {
	HelperPresent(context.Context, string, string) (bool, error)
}

func (d *DockerCLI) HelperPresent(ctx context.Context, kind, id string) (bool, error) {
	if !containerReferencePattern.MatchString(id) || (kind != "apply" && kind != "dry-run") {
		return false, errors.New("invalid updater identity")
	}
	name := "anxi-panel-updater-" + id
	if kind == "apply" {
		name = "anxi-panel-updater-apply-" + id
	}
	raw, err := d.command(ctx, 8*time.Second, "ps", "--all", "--filter", "name=^/"+regexp.QuoteMeta(name)+"$", "--format", "{{json .}}")
	if err != nil {
		return false, err
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		return false, nil
	}
	var match struct{ Names, State string }
	if err := json.Unmarshal(raw, &match); err != nil || match.Names != name {
		return false, errors.New("ambiguous updater container identity")
	}
	info, err := d.InspectContainer(ctx, name)
	if err != nil {
		return false, err
	}
	labelID := info.Labels["com.anxi-panel.updater.id"]
	// Older helpers had only the role label and the ID in their exact name.
	if info.Name != name || info.Labels["com.anxi-panel.updater"] != kind || (labelID != "" && labelID != id) {
		return false, errors.New("updater container label mismatch")
	}
	switch match.State {
	case "exited", "dead":
		return false, nil
	case "created", "running", "restarting", "paused", "removing":
		return true, nil
	default:
		return false, errors.New("unknown updater container state")
	}
}

func (s *Service) helperPresent(ctx context.Context, kind, id string) (bool, error) {
	inspector, ok := s.docker.(helperInspector)
	if !ok {
		return false, errors.New("helper inspection is unavailable")
	}
	check, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	return inspector.HelperPresent(check, kind, id)
}

func (s *Service) probeDue(t time.Time) bool {
	return !t.IsZero() && s.now().Sub(t) >= updaterProbeDelay
}

func (s *Service) ApplyStatus() (ApplyStatus, error) {
	current, err := s.applyStore.Read()
	if err != nil || !IsActiveApplyPhase(current.Phase) || !s.probeDue(current.UpdatedAt) || s.currentVersion == "" {
		return current, err
	}
	guard, err := lockUpdateFile(s.applyStore.Path()+".dispatch", true)
	if err != nil {
		return current, nil
	}
	defer guard.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	return s.reconcileApply(ctx, s.currentVersion, current)
}

// The dispatch lease is held. Require exclusive execution, exact Docker
// absence and matching deployment evidence before releasing an abandoned job.
func (s *Service) reconcileApply(ctx context.Context, version string, initial ApplyStatus) (ApplyStatus, error) {
	if !IsActiveApplyPhase(initial.Phase) || !s.probeDue(initial.UpdatedAt) {
		return initial, nil
	}
	lease, err := lockUpdateFile(s.applyStore.Path()+".execution", true)
	if err != nil {
		return initial, nil
	}
	defer lease.Close()
	prev, err := s.applyStore.Read()
	if err != nil || prev.UpdateID != initial.UpdateID || !IsActiveApplyPhase(prev.Phase) || !s.probeDue(prev.UpdatedAt) {
		return prev, err
	}
	if !containerReferencePattern.MatchString(prev.UpdateID) {
		return prev, errors.New("invalid persisted updater ID")
	}
	if running, err := s.helperPresent(ctx, "apply", prev.UpdateID); err != nil || running {
		return prev, nil
	}
	next := prev
	next.Logs = append([]LogEntry{}, prev.Logs...)
	current, versionErr := NormalizeTargetVersion(version)
	capability := s.Capability(ctx)
	// A crash between changing .env and recreating the service leaves a
	// deterministic Compose mismatch. Once the helper is proven gone, flag
	// this for manual review instead of blocking login indefinitely.
	if versionErr != nil || (!capability.Supported && !(capability.Code == CodeComposeMetadataInvalid && capability.CurrentContainer != "")) {
		return prev, nil
	}
	oldDeployment := capability.Supported && current == prev.FromVersion && (prev.OriginalImage == "" || prev.OriginalImage == capability.CurrentImage)
	if oldDeployment && prev.OriginalDigest != "" {
		actual, err := s.docker.ImageDigest(ctx, capability.CurrentImage)
		if err != nil {
			return prev, nil
		}
		oldDeployment = actual == prev.OriginalDigest && (capability.currentImageID == "" || capability.currentImageID == actual)
	}
	beforeMutation := prev.Phase == PhaseChecking || prev.Phase == PhaseBackingUp ||
		(prev.Phase == PhasePulling && prev.SelectedImage == "" && prev.SelectedDigest == "")
	// A terminal receipt is created only after health verification or rollback
	// when publishing the canonical state failed. Check its transaction and
	// the actual deployment before using it.
	var receipt ApplyStatus
	path := filepath.Join(s.dataDir, "updater", "backups", prev.UpdateID, "terminal-status.json")
	data, readErr := os.ReadFile(path)
	hasReceipt := readErr == nil && json.Unmarshal(data, &receipt) == nil && receipt.UpdateID == prev.UpdateID && receipt.OperationID == prev.OperationID &&
		receipt.RequestID == prev.RequestID && receipt.FromVersion == prev.FromVersion && receipt.ToVersion == prev.ToVersion &&
		receipt.OriginalImage == prev.OriginalImage && receipt.OriginalDigest == prev.OriginalDigest && receipt.FinishedAt != nil
	recoveredTarget := false
	if hasReceipt && capability.Supported && receipt.Phase == PhaseSucceeded && current == receipt.ToVersion &&
		receipt.SelectedDigest != "" && receipt.SelectedDigest == prev.SelectedDigest && receipt.SelectedImage == prev.SelectedImage && capability.CurrentImage == receipt.SelectedImage {
		actual, err := s.docker.ImageDigest(ctx, capability.CurrentImage)
		if err != nil {
			return prev, nil
		}
		recoveredTarget = actual == receipt.SelectedDigest && (capability.currentImageID == "" || capability.currentImageID == actual)
	}
	finished := s.now().UTC()
	switch {
	case hasReceipt && (recoveredTarget || (oldDeployment && receipt.Phase == PhaseFailedRolledBack)):
		next = receipt
	case beforeMutation && oldDeployment:
		next.Phase, next.ErrorCode, next.Error = PhaseFailedRolledBack, CodeHelperStartFailed, "升级进程已退出，已核对原部署，未执行切换。"
		next.Result = "原面板保持不变，可重新发起升级"
	default:
		next.Phase, next.ErrorCode, next.Error = PhaseRollbackFailed, "helper_recovery_required", "升级进程已退出，无法确认切换结果。请核对实际运行版本和升级备份。"
		next.Result = "已保留当前部署和恢复材料，未自动重试"
	}
	next.UpdatedAt = finished
	if next.FinishedAt == nil {
		next.FinishedAt = &finished
	}
	next.Progress = 100
	next.Logs = append(next.Logs, LogEntry{At: finished, Level: "warn", Message: next.Result})
	if _, err := s.applyStore.CompareAndSwap(prev, next); err != nil {
		return prev, err
	}
	return s.applyStore.Read()
}

func activeDryRun(v DryRunStatus) bool { return v.Phase == "starting" || v.Phase == "running" }

func (s *Service) Status() (DryRunStatus, error) {
	v, err := s.store.Read()
	if err != nil || !activeDryRun(v) || !s.probeDue(v.UpdatedAt) {
		return v, err
	}
	dispatch, err := lockUpdateFile(s.store.Path()+".dispatch", true)
	if err != nil {
		return v, nil
	}
	defer dispatch.Close()
	return s.reconcileDryRun(context.Background(), v)
}

func (s *Service) reconcileDryRun(ctx context.Context, v DryRunStatus) (DryRunStatus, error) {
	if !activeDryRun(v) || !s.probeDue(v.UpdatedAt) {
		return v, nil
	}
	lease, err := lockUpdateFile(s.store.Path()+".execution", true)
	if err != nil {
		return v, nil
	}
	defer lease.Close()
	prev, err := s.store.Read()
	if err != nil || v.ID != prev.ID || !activeDryRun(prev) || !s.probeDue(prev.UpdatedAt) {
		return prev, err
	}
	if alive, err := s.helperPresent(ctx, "dry-run", prev.ID); err != nil || alive {
		return prev, nil
	}
	finished := s.now().UTC()
	prev.Phase, prev.ErrorCode, prev.Error = "failed", CodeHelperStartFailed, "预检进程已退出，请重新预检。"
	prev.UpdatedAt, prev.FinishedAt = finished, &finished
	prev.Logs = append(prev.Logs, LogEntry{At: finished, Level: "error", Message: prev.Error})
	return prev, s.store.Write(prev)
}

func dispatchLease(path string) (*os.File, error) {
	lease, err := lockUpdateFile(path+".dispatch", true)
	if errors.Is(err, errUpdateBusy) {
		return nil, ValidationError{Code: CodeUpdateInProgress, Message: "面板升级进程正在交接或核验，请稍后再试"}
	}
	if err != nil {
		return nil, fmt.Errorf("lock updater dispatch: %w", err)
	}
	return lease, nil
}
