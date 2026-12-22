package updater

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/anxi-panel/stardew-server-anxi-panel/backend/internal/storage"
)

// BeginMutation takes a shared lease before reading the phase. A writer
// admitted just before the helper publishes "recreating" must finish before
// shutdown. A new writer after that phase cannot enter even after the drain.
func (s *Service) BeginMutation() (func(), error) {
	lease, err := openUpdateLock(s.applyStore.Path()+".writers", true, true)
	if err != nil {
		return nil, err
	}
	if s.CutoverInProgress() {
		_ = lease.Close()
		return nil, errUpdateBusy
	}
	return func() { _ = lease.Close() }, nil
}

// The caller has already closed admission via the durable phase and holds
// the execution lease. If a long job is still active, leave the old Panel up.
func waitForMutationDrain(ctx context.Context, path string) error {
	budget, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	ticker := time.NewTicker(200 * time.Millisecond)
	defer ticker.Stop()
	for {
		if err := budget.Err(); err != nil {
			return err
		}
		lease, err := lockUpdateFile(path+".writers", true)
		if err == nil {
			return lease.Close()
		}
		if !errors.Is(err, errUpdateBusy) {
			return err
		}
		select {
		case <-budget.Done():
			return budget.Err()
		case <-ticker.C:
		}
	}
}

// The result of stop alone is not evidence that the writer is gone. A lost
// response is recoverable only if a separate inspect proves it has exited.
func stopPanelWriter(ctx context.Context, executor ApplyExecutor, container string) error {
	stopCtx, cancel := context.WithTimeout(ctx, 60*time.Second)
	stopErr := executor.Run(stopCtx, "stop", "--time", "45", container)
	cancel()
	inspectCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	state, err := executor.Output(inspectCtx, "inspect", "--format", "{{.State.Status}}", container)
	if err != nil || (strings.TrimSpace(state) != "exited" && strings.TrimSpace(state) != "dead") {
		return errors.Join(errors.New("could not verify stopped panel database writer"), stopErr, err)
	}
	return nil
}

func backupAtCutover(ctx context.Context, db, backupDir string) error {
	// Keep the earlier online backup until the replacement has passed SQLite's
	// integrity check. Never consume an incomplete cutover file on failure.
	next := filepath.Join(backupDir, "cutover.db")
	if err := storage.BackupStoppedDatabase(ctx, db, next); err != nil {
		return err
	}
	return atomicReplaceFile(next, filepath.Join(backupDir, "panel.db"))
}

// The caller must positively verify that neither Panel can write to db. Move
// stale sidecars aside before the atomic switch; if the switch fails, put
// them back so an administrator still has the complete previous file set.
func restoreStoppedDatabase(ctx context.Context, db, backupDir string) error {
	backup := filepath.Join(backupDir, "panel.db")
	info, err := os.Lstat(backup)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		return errors.New("invalid rollback database")
	}
	// Copy in bounded memory on the destination filesystem, then verify the
	// exact bytes we will publish. A damaged backup or a full disk must leave
	// both the current database and all its sidecars untouched.
	source, err := os.Open(backup)
	if err != nil {
		return err
	}
	defer source.Close()
	temp, err := os.CreateTemp(filepath.Dir(db), ".restore-db-*.tmp")
	if err != nil {
		return err
	}
	name := temp.Name()
	defer os.Remove(name)
	defer os.Remove(name + "-wal")
	defer os.Remove(name + "-shm")
	n, copyErr := io.Copy(temp, source)
	if err := errors.Join(copyErr, temp.Sync(), temp.Close()); err != nil {
		return err
	}
	if n != info.Size() {
		return errors.New("rollback database size changed")
	}
	if err := storage.VerifyDatabaseBackup(ctx, name); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	var moved []string
	undo := func(cause error) error {
		for _, suffix := range moved {
			cause = errors.Join(cause, os.Rename(db+".before-rollback"+suffix, db+suffix))
		}
		return cause
	}
	for _, suffix := range []string{"-wal", "-shm", "-journal"} {
		source := db + suffix
		info, err := os.Lstat(source)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil || !info.Mode().IsRegular() {
			return undo(fmt.Errorf("unsafe database sidecar %s", suffix))
		}
		target := db + ".before-rollback" + suffix
		if _, err := os.Lstat(target); !errors.Is(err, os.ErrNotExist) {
			return undo(errors.New("unresolved previous database recovery"))
		}
		if err := os.Rename(source, target); err != nil {
			return undo(err)
		}
		moved = append(moved, suffix)
	}
	if err := atomicReplaceFile(name, db); err != nil {
		return undo(err)
	}
	var cleanupErr error
	for _, suffix := range moved {
		cleanupErr = errors.Join(cleanupErr, os.Remove(db+".before-rollback"+suffix))
	}
	return cleanupErr
}

// MigrationDatabase is used only by the legacy conversion helper. Use the
// same SQLite snapshot and rollback protocol as normal Compose updates.
func MigrationDatabase(ctx context.Context, action, backup, relative string) error {
	root := "/data"
	backupDir := filepath.Dir(backup)
	if filepath.Dir(backupDir) != "/data/updater/backups" || filepath.Base(backup) != "panel.db" || !filepath.IsLocal(relative) || filepath.Clean(relative) == "." {
		return errors.New("invalid migration database paths")
	}
	db := filepath.Join(root, relative)
	switch action {
	case "snapshot":
		return backupAtCutover(ctx, db, backupDir)
	case "restore":
		return restoreStoppedDatabase(ctx, db, backupDir)
	}
	return errors.New("unknown database action")
}
