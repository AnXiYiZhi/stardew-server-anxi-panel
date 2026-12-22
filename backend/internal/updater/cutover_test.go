package updater

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	_ "modernc.org/sqlite"
)

func writeFixtureDB(t *testing.T, path, value string) {
	t.Helper()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec("CREATE TABLE IF NOT EXISTS sample (id INTEGER PRIMARY KEY, value TEXT);"); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT OR REPLACE INTO sample(id,value) VALUES (1,?)", value); err != nil {
		t.Fatal(err)
	}
}

func readFixtureDB(t *testing.T, path string) string {
	t.Helper()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var value string
	if err = db.QueryRow("SELECT value FROM sample WHERE id=1").Scan(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

type cutoverExecutor struct {
	*applyScenarioExecutor
	afterPull, afterRecreate func()
	loseDaemon               bool
	unavailable              bool
}

func (e *cutoverExecutor) Run(ctx context.Context, args ...string) error {
	if e.loseDaemon && e.currentNew && args[0] == "stop" {
		e.unavailable = true
	}
	if e.unavailable {
		return errors.New("daemon unavailable")
	}
	err := e.applyScenarioExecutor.Run(ctx, args...)
	if err == nil && args[0] == "pull" && e.afterPull != nil {
		e.afterPull()
	}
	if err == nil && containsArg(args, "up") && e.currentNew && e.afterRecreate != nil {
		e.afterRecreate()
	}
	return err
}
func (e *cutoverExecutor) Output(ctx context.Context, args ...string) (string, error) {
	if e.unavailable {
		return "", errors.New("daemon unavailable")
	}
	return e.applyScenarioExecutor.Output(ctx, args...)
}

func TestCutoverIncludesCommittedWALAndRejectsDamagedRollback(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	path := filepath.Join(dir, "writer.db")
	writeFixtureDB(t, path, "before")
	live, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer live.Close()
	live.SetMaxOpenConns(1)
	if _, err := live.Exec("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; UPDATE sample SET value='in wal' WHERE id=1"); err != nil {
		t.Fatal(err)
	}
	// Copy the quiescent writer's bytes, then exercise recovery solely on
	// the private clone as if the writer had died without checkpointing.
	stopped := filepath.Join(dir, "stopped.db")
	for _, suffix := range []string{"", "-wal"} {
		data, err := os.ReadFile(path + suffix)
		if err != nil || len(data) == 0 {
			t.Fatalf("missing fixture %s: %v", suffix, err)
		}
		if err := os.WriteFile(stopped+suffix, data, 0600); err != nil {
			t.Fatal(err)
		}
	}
	backup := filepath.Join(dir, "backup")
	if err := backupAtCutover(ctx, stopped, backup); err != nil {
		t.Fatal(err)
	}
	snapshot := filepath.Join(backup, "panel.db")
	if got := readFixtureDB(t, snapshot); got != "in wal" {
		t.Fatalf("lost committed WAL: %q", got)
	}
	if err := os.WriteFile(snapshot, []byte("damaged backup"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		if err := os.WriteFile(stopped+suffix, []byte("protected"+suffix), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := restoreStoppedDatabase(ctx, stopped, backup); err == nil {
		t.Fatal("accepted damaged rollback database")
	}
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		data, err := os.ReadFile(stopped + suffix)
		if err != nil || string(data) != "protected"+suffix {
			t.Fatalf("damaged sidecar: %q", suffix)
		}
	}
}

func TestRollbackLeavesAllFilesUntouchedWhenStopIsUnconfirmed(t *testing.T) {
	e := &cutoverExecutor{applyScenarioExecutor: &applyScenarioExecutor{unhealthy: true}, loseDaemon: true}
	opts, store, _, db := prepareApplyTest(t, e.applyScenarioExecutor)
	opts.Executor = e
	e.afterRecreate = func() {
		for _, suffix := range []string{"", "-wal", "-shm"} {
			if err := os.WriteFile(db+suffix, []byte("live"+suffix), 0600); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := RunApply(context.Background(), opts); err == nil {
		t.Fatal("wanted failed rollback")
	}
	state, err := store.Read()
	if err != nil || state.Phase != PhaseRollbackFailed || !e.unavailable {
		t.Fatalf("failure was not exercised: %s %v", state.Phase, err)
	}
	for _, suffix := range []string{"", "-wal", "-shm"} {
		if b, err := os.ReadFile(db + suffix); err != nil || string(b) != "live"+suffix {
			t.Errorf("rollback changed live file %q", suffix)
		}
	}
}

func TestRollbackPreservesWritesDuringPull(t *testing.T) {
	e := &cutoverExecutor{applyScenarioExecutor: &applyScenarioExecutor{unhealthy: true}}
	opts, store, _, db := prepareApplyTest(t, e.applyScenarioExecutor)
	opts.Executor = e
	for _, path := range []string{db, filepath.Join(opts.BackupDir, "panel.db")} {
		if err := os.Remove(path); err != nil {
			t.Fatal(err)
		}
		writeFixtureDB(t, path, "before pull")
	}
	e.afterPull = func() { writeFixtureDB(t, db, "acknowledged") }
	e.afterRecreate = func() { writeFixtureDB(t, db, "new schema") }
	if err := RunApply(context.Background(), opts); err == nil {
		t.Fatal("expected rollback")
	}
	state, err := store.Read()
	if err != nil || state.Phase != PhaseFailedRolledBack {
		t.Fatalf("phase %s %v", state.Phase, err)
	}
	if got := readFixtureDB(t, db); got != "acknowledged" {
		t.Fatalf("lost committed write: %q", got)
	}
	calls := flattenCalls(e.calls)
	if !strings.Contains(calls, "stop ") || strings.Index(calls, "stop ") > strings.Index(calls, " up ") {
		t.Fatal("first stop must precede cutover")
	}
}

func TestCutoverDrainsAdmittedWritesBeforeStopping(t *testing.T) {
	for _, abort := range []bool{false, true} {
		t.Run(map[bool]string{false: "drained", true: "canceled"}[abort], func(t *testing.T) {
			e := &applyScenarioExecutor{}
			opts, store, _, db := prepareApplyTest(t, e)
			s := NewService(ServiceOptions{DataDir: opts.DataDir})
			release, err := s.BeginMutation()
			if err != nil {
				t.Fatal(err)
			}
			defer release()
			second, err := s.BeginMutation()
			if err != nil {
				t.Fatal(err)
			}
			second()
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			done := make(chan error, 1)
			go func() { done <- RunApply(ctx, opts) }()
			for {
				state, err := store.Read()
				if err != nil {
					t.Fatal(err)
				}
				if state.Phase == PhaseRecreating {
					break
				}
				select {
				case err := <-done:
					t.Fatalf("apply finished before the writer: %v", err)
				case <-time.After(5 * time.Millisecond):
				}
			}
			if closeNew, err := s.BeginMutation(); err == nil {
				closeNew()
				t.Fatal("accepted writer after admission closed")
			}
			if abort {
				cancel()
				if err := <-done; err == nil {
					t.Fatal("expected canceled drain")
				}
				state, err := store.Read()
				if err != nil || state.ErrorCode != "panel_writes_pending" || strings.Contains(flattenCalls(e.calls), "stop ") {
					t.Fatalf("unsafe aborted drain: %v %s", err, state.ErrorCode)
				}
				return
			}
			writeFixtureDB(t, db, "finished after cutover began")
			release()
			if err := <-done; err != nil {
				t.Fatal(err)
			}
			if got := readFixtureDB(t, filepath.Join(opts.BackupDir, "panel.db")); got != "finished after cutover began" {
				t.Fatalf("missing drained write: %q", got)
			}
		})
	}
}
