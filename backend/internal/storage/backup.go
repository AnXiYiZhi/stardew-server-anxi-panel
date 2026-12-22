package storage

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// BackupStoppedDatabase takes the authoritative snapshot after the old Panel
// has exited. SQLite includes committed WAL frames even after an unclean exit.
// Refuse missing and empty databases instead of creating an empty rollback point.
func BackupStoppedDatabase(ctx context.Context, source, target string) error {
	info, err := os.Lstat(source)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		return errors.New("missing or invalid source database")
	}
	db, err := sql.Open("sqlite", "file:"+filepath.ToSlash(source)+"?mode=rw")
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(1)
	backupErr := (&Store{db: db}).BackupTo(ctx, target)
	return errors.Join(backupErr, db.Close())
}

// BackupTo creates a consistent SQLite snapshot while the WAL database remains
// online. It deliberately uses VACUUM INTO instead of copying panel.db.
func (s *Store) BackupTo(ctx context.Context, target string) error {
	if s == nil || s.db == nil {
		return fmt.Errorf("database is not initialized")
	}
	target = filepath.Clean(strings.TrimSpace(target))
	if !filepath.IsAbs(target) {
		return fmt.Errorf("backup target must be absolute")
	}
	if err := os.MkdirAll(filepath.Dir(target), 0o700); err != nil {
		return fmt.Errorf("create database backup dir: %w", err)
	}
	if err := os.Chmod(filepath.Dir(target), 0o700); err != nil {
		return fmt.Errorf("secure database backup dir: %w", err)
	}
	if err := os.Remove(target); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("remove stale database backup: %w", err)
	}
	if _, err := s.db.ExecContext(ctx, "VACUUM INTO ?", target); err != nil {
		return fmt.Errorf("vacuum database backup: %w", err)
	}
	if err := os.Chmod(target, 0o600); err != nil {
		return fmt.Errorf("secure database backup: %w", err)
	}
	return VerifyDatabaseBackup(ctx, target)
}

// VerifyDatabaseBackup checks a private, fully written snapshot before it is
// published or used to replace a stopped database.
func VerifyDatabaseBackup(ctx context.Context, target string) error {
	info, err := os.Lstat(target)
	if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
		return errors.New("missing or invalid database backup")
	}
	backupDB, err := sql.Open("sqlite", "file:"+filepath.ToSlash(target)+"?mode=ro")
	if err != nil {
		return fmt.Errorf("open database backup for verification: %w", err)
	}
	defer backupDB.Close()
	var integrity string
	if err := backupDB.QueryRowContext(ctx, "PRAGMA integrity_check").Scan(&integrity); err != nil {
		return fmt.Errorf("verify database backup: %w", err)
	}
	if integrity != "ok" {
		return fmt.Errorf("database backup integrity check failed")
	}
	return nil
}
