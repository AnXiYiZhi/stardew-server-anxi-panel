package updater

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type cleanupWithNewApply struct {
	*applyScenarioExecutor
	before func()
}

func (e *cleanupWithNewApply) Output(ctx context.Context, args ...string) (string, error) {
	if e.before != nil {
		f := e.before
		e.before = nil
		f()
	}
	return e.applyScenarioExecutor.Output(ctx, args...)
}

func TestCleanupCannotReplaceNewApply(t *testing.T) {
	service, runtime := newApplyServiceTest(t, &fakeDatabaseBackupper{})
	old := ApplyStatus{UpdateID: "previous", Phase: PhaseSucceeded, FromVersion: "0.1.13", ToVersion: "0.1.14",
		OriginalImage: "anxiyizhi/stardew-server-anxi-panel:0.1.13", OriginalDigest: "sha256:old",
		SelectedImage: runtime.info.Image, SelectedDigest: "sha256:current"}
	if err := service.applyStore.Write(old); err != nil {
		t.Fatal(err)
	}
	var active ApplyStatus
	e := &cleanupWithNewApply{applyScenarioExecutor: &applyScenarioExecutor{oldImage: old.OriginalImage, newImage: old.SelectedImage}}
	e.before = func() {
		var err error
		active, err = service.StartApply(context.Background(), "0.1.14", "0.1.15")
		if err != nil {
			t.Fatal(err)
		}
	}
	if _, err := service.reconcileCompletedImageCleanupOnce(context.Background(), "0.1.14", e); err != nil {
		t.Fatal(err)
	}
	after, err := service.ApplyStatus()
	if err != nil || active.UpdateID == "" || after.UpdateID != active.UpdateID || after.CleanupCompleted || after.Phase != PhaseBackingUp {
		t.Fatalf("cleanup overwrote new apply: %+v err=%v", after, err)
	}
}

func TestLateHelperCannotClaimAnotherUpdate(t *testing.T) {
	e := &applyScenarioExecutor{}
	opts, store, _, _ := prepareApplyTest(t, e)
	status, err := store.Read()
	if err != nil {
		t.Fatal(err)
	}
	status.UpdateID = "newer"
	if err := store.Write(status); err != nil {
		t.Fatal(err)
	}
	if err := RunApply(context.Background(), opts); err == nil {
		t.Fatal("late helper ran")
	}
	got, err := store.Read()
	if err != nil || len(e.calls) != 0 || got.UpdateID != "newer" || got.Phase != PhaseBackingUp {
		t.Fatalf("changed a different transaction: %+v", got)
	}
}

func TestStateWriteFailureDoesNotSkipRollback(t *testing.T) {
	e := &cutoverExecutor{applyScenarioExecutor: &applyScenarioExecutor{}}
	opts, _, env, db := prepareApplyTest(t, e.applyScenarioExecutor)
	opts.Executor = e
	e.afterRecreate = func() {
		if err := os.Rename(opts.StateFile, opts.StateFile+".before"); err != nil {
			t.Fatal(err)
		}
		if err := os.Mkdir(opts.StateFile, 0700); err != nil {
			t.Fatal(err)
		}
		writeFixtureDB(t, db, "new version")
	}
	if err := RunApply(context.Background(), opts); err == nil {
		t.Fatal("success despite broken state path")
	}
	data, err := os.ReadFile(env)
	if err != nil || !strings.Contains(string(data), opts.CurrentImage) || e.currentNew || readFixtureDB(t, db) != "old-database" {
		t.Fatal("rollback did not restore environment, panel and database")
	}
	if _, err := os.Stat(filepath.Join(opts.BackupDir, "terminal-status.json")); err != nil {
		t.Fatal(err)
	}
}

func TestExecutionLockExcludesAnotherOwner(t *testing.T) {
	name := filepath.Join(t.TempDir(), "op")
	f, err := lockUpdateFile(name, true)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if other, err := lockUpdateFile(name, true); !errors.Is(err, errUpdateBusy) {
		if other != nil {
			other.Close()
		}
		t.Fatal("second owner got lock")
	}
}

type detachedRuntime struct {
	*fakeRuntime
	active     bool
	inspectErr error
	beforeAck  func(context.Context)
}

func (d *detachedRuntime) HelperPresent(_ context.Context, _, _ string) (bool, error) {
	return d.active, d.inspectErr
}
func (d *detachedRuntime) StartApplyHelper(ctx context.Context, spec ApplyHelperSpec) error {
	d.applySpecs = append(d.applySpecs, spec)
	if d.beforeAck != nil {
		d.beforeAck(ctx)
	}
	return d.applyStartErr
}

func TestApplyRequestIdentityIsBoundToTarget(t *testing.T) {
	s, runtime := newApplyServiceTest(t, &fakeDatabaseBackupper{})
	ctx := context.Background()
	key := strings.Repeat("f", 32)
	first, err := s.StartApplyRequest(ctx, "0.1.14", "0.1.15", key)
	if err != nil || first.RequestID != key {
		t.Fatalf("request identity: %v", err)
	}
	again, err := s.StartApplyRequest(ctx, "0.1.14", "v0.1.15", key)
	if err != nil || again.UpdateID != first.UpdateID || len(runtime.applySpecs) != 1 {
		t.Fatalf("duplicate: %v", err)
	}
	if _, err := s.StartApplyRequest(ctx, "0.1.14", "0.1.16", key); err == nil {
		t.Fatal("accepted new target for old identity")
	}
	if _, err := s.StartApplyRequest(ctx, "0.1.14", "0.1.15", "invalid"); err == nil {
		t.Fatal("accepted invalid identity")
	}
}

func TestLostApplyAckKeepsOneOperation(t *testing.T) {
	for _, started := range []bool{false, true} {
		t.Run(map[bool]string{false: "unknown", true: "progress"}[started], func(t *testing.T) {
			service, runtime := newApplyServiceTest(t, &fakeDatabaseBackupper{})
			runtime.applyStartErr = context.DeadlineExceeded
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			probe := &detachedRuntime{fakeRuntime: runtime, active: started}
			service.docker = probe
			probe.beforeAck = func(launch context.Context) {
				cancel()
				if launch.Err() != nil {
					t.Fatal("request cancellation killed Docker dispatch")
				}
				if !started {
					return
				}
				store := NewApplyStateStore(service.applyStore.Path())
				status, err := store.Read()
				if err != nil {
					t.Fatal(err)
				}
				status.Phase, status.Progress = PhasePulling, 30
				if err := store.Write(status); err != nil {
					t.Fatal(err)
				}
			}
			first, err := service.StartApply(ctx, "0.1.14", "0.1.15")
			if err != nil || !IsActiveApplyPhase(first.Phase) || started && first.Phase != PhasePulling {
				t.Fatalf("first=%+v err=%v", first, err)
			}
			again, err := service.StartApply(context.Background(), "0.1.14", "0.1.16")
			if err == nil || again.UpdateID != first.UpdateID || len(runtime.applySpecs) != 1 {
				t.Fatalf("duplicate helper: %+v %v", again, err)
			}
		})
	}
}

func TestCutoverGuardVerifiesAbandonedTransactionBeforeLogin(t *testing.T) {
	for _, scenario := range []string{"running", "unreachable", "changed compose", "lost health acknowledgement", "recorded rollback", "image tag moved"} {
		t.Run(scenario, func(t *testing.T) {
			s, r := newApplyServiceTest(t, &fakeDatabaseBackupper{})
			s.currentVersion = "0.1.14"
			probe := &detachedRuntime{fakeRuntime: r, active: scenario == "running"}
			s.docker = probe
			if scenario == "unreachable" {
				probe.inspectErr = errors.New("unavailable")
			}
			if scenario == "changed compose" {
				r.resolveErr = errors.New("compose mismatch")
			}
			digest, _ := r.ImageDigest(context.Background(), r.info.Image)
			if scenario == "image tag moved" {
				r.info.ImageID = "sha256:" + strings.Repeat("e", 64)
			}
			old := ApplyStatus{UpdateID: "lost", Phase: PhaseRollingBack, FromVersion: s.currentVersion, ToVersion: "0.1.15",
				OriginalImage: r.info.Image, OriginalDigest: digest, UpdatedAt: time.Now().UTC().Add(-time.Hour)}
			if err := s.applyStore.Write(old); err != nil {
				t.Fatal(err)
			}
			if scenario == "recorded rollback" || scenario == "image tag moved" {
				terminal := old
				now := time.Now().UTC()
				terminal.FinishedAt = &now
				terminal.Phase = PhaseFailedRolledBack
				path := filepath.Join(s.dataDir, "updater", "backups", old.UpdateID, "terminal-status.json")
				if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
					t.Fatal(err)
				}
				if err := writeJSONAtomic(path, terminal, 0600); err != nil {
					t.Fatal(err)
				}
			}
			blocked := s.CutoverInProgress()
			after, err := s.applyStore.Read()
			if err != nil {
				t.Fatal(err)
			}
			wantBlocked := scenario == "running" || scenario == "unreachable"
			if blocked != wantBlocked || len(r.applySpecs) != 0 {
				t.Fatalf("guard=%t dispatch=%d", blocked, len(r.applySpecs))
			}
			if wantBlocked && after.Phase != old.Phase {
				t.Fatal("overrode live or unknown helper")
			}
			if scenario == "recorded rollback" && after.Phase != PhaseFailedRolledBack {
				t.Fatal("terminal record ignored")
			}
			if !wantBlocked && scenario != "recorded rollback" && after.ErrorCode != "helper_recovery_required" {
				t.Fatal("unverified state accepted")
			}
		})
	}
}

func TestApplyRejectsMovedOriginalTagBeforeBackup(t *testing.T) {
	db := &fakeDatabaseBackupper{}
	s, r := newApplyServiceTest(t, db)
	r.info.ImageID = "sha256:" + strings.Repeat("a", 64)
	if _, err := s.StartApply(context.Background(), "0.1.14", "0.1.15"); err == nil || db.calls != 0 || len(r.applySpecs) != 0 {
		t.Fatal("unsafe rollback target accepted")
	}
}

func TestAbandonedApplyRequiresDeploymentAndProcessEvidence(t *testing.T) {
	for _, tc := range []struct {
		name, phase                     string
		alive, uncertain, manual, allow bool
	}{
		{"checking", PhaseChecking, false, false, false, true},
		{"before dispatch", PhaseBackingUp, false, false, false, true},
		{"alive", PhaseChecking, true, false, false, false},
		{"unknown", PhaseChecking, false, true, false, false},
		{"interrupted after cutover", PhaseWaitingHealth, false, false, true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			service, runtime := newApplyServiceTest(t, &fakeDatabaseBackupper{})
			probe := &detachedRuntime{fakeRuntime: runtime, active: tc.alive}
			if tc.uncertain {
				probe.inspectErr = errors.New("daemon unavailable")
			}
			service.docker = probe
			service.currentVersion = "0.1.14"
			old := ApplyStatus{UpdateID: "orphan", Phase: tc.phase, FromVersion: "0.1.14", ToVersion: "0.1.15", UpdatedAt: time.Now().UTC().Add(-72 * time.Hour)}
			if err := service.applyStore.Write(old); err != nil {
				t.Fatal(err)
			}
			status, err := service.ApplyStatus()
			if err != nil {
				t.Fatal(err)
			}
			if tc.manual && status.ErrorCode != "helper_recovery_required" {
				t.Fatalf("manual check missing: %+v", status)
			}
			if tc.allow && status.Phase != PhaseFailedRolledBack {
				t.Fatalf("not reconciled: %+v", status)
			}
			if !tc.manual && !tc.allow && status.Phase != tc.phase {
				t.Fatal("stole running or uncertain job")
			}
			// Replaying is never implicit, even for safely terminated work.
			if len(runtime.applySpecs) != 0 {
				t.Fatal("replayed helper during status")
			}
			service.currentVersion = ""
			_, err = service.StartApply(context.Background(), "0.1.14", "0.1.16")
			if (err == nil) != tc.allow || (len(runtime.applySpecs) == 1) != tc.allow {
				t.Fatalf("unexpected start: %v, starts=%d", err, len(runtime.applySpecs))
			}
		})
	}
}

func TestDryRunCannotReuseAnotherTargetOrLateOwner(t *testing.T) {
	service, runtime := newApplyServiceTest(t, &fakeDatabaseBackupper{})
	probe := &detachedRuntime{fakeRuntime: runtime, active: true}
	service.docker = probe
	prev := DryRunStatus{ID: "stale", Phase: "running", TargetVersion: "0.1.15", UpdatedAt: time.Now().UTC().Add(-72 * time.Hour)}
	if err := service.store.Write(prev); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	if _, err := service.StartDryRun(ctx, "0.1.16"); err == nil {
		t.Fatal("reused wrong target")
	}
	live, err := service.StartDryRun(ctx, "v0.1.15")
	if err != nil || live.ID != prev.ID {
		t.Fatal("did not reuse matching run")
	}
	probe.active = false
	next, err := service.StartDryRun(ctx, "0.1.16")
	if err != nil || next.ID == prev.ID || next.TargetVersion != "0.1.16" || len(probe.helperSpecs) != 1 {
		t.Fatalf("new dry-run=%+v err=%v", next, err)
	}
	if err := RunDryRun(ctx, DryRunOptions{RunID: "stale", StateFile: service.store.Path(), TargetVersion: "0.1.15"}); err == nil {
		t.Fatal("late dry run took over")
	}
	got, err := service.Status()
	if err != nil || got.ID != next.ID || got.Phase != "running" {
		t.Fatal("late dry run changed active owner")
	}
}

func TestDockerHelperEvidenceRequiresExactOwner(t *testing.T) {
	for _, tc := range []struct {
		name, state, label string
		alive, bad         bool
	}{
		{"absent", "", "", false, false}, {"running", "running", "abc", true, false}, {"legacy", "running", "", true, false}, {"ambiguous", "running", "other", false, true}, {"exited", "exited", "abc", false, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			d := NewDockerCLI()
			d.commandForTest = func(_ context.Context, _ time.Duration, args ...string) ([]byte, error) {
				switch args[0] {
				case "ps":
					if !containsArg(args, "name=^/anxi-panel-updater-apply-abc$") {
						t.Fatalf("unscoped query %v", args)
					}
					if tc.state == "" {
						return nil, nil
					}
					return json.Marshal(map[string]any{"Names": "anxi-panel-updater-apply-abc", "State": tc.state})
				case "inspect":
					return json.Marshal([]any{map[string]any{"Name": "/anxi-panel-updater-apply-abc", "Config": map[string]any{"Labels": map[string]string{"com.anxi-panel.updater": "apply", "com.anxi-panel.updater.id": tc.label}}}})
				default:
					return nil, errors.New("unexpected command")
				}
			}
			alive, err := d.HelperPresent(context.Background(), "apply", "abc")
			if alive != tc.alive || (err != nil) != tc.bad {
				t.Fatalf("alive=%v err=%v", alive, err)
			}
		})
	}
}
