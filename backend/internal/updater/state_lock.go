package updater

import (
	"errors"
	"os"
	"path/filepath"
)

var errUpdateBusy = errors.New("update operation in progress")

// On Windows a concurrent reader can block an atomic rename even with
// FILE_SHARE_DELETE. Coordinate on the stable sibling, without creating
// files or directories for a read of a fresh installation.
func lockUpdateReader(path string) (*os.File, error) {
	f, err := os.Open(path + ".lock")
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err := lockUpdateHandle(f, false, true); err != nil {
		_ = f.Close()
		return nil, err
	}
	return f, nil
}

// Lock a stable sibling, never the atomically replaced JSON inode. Both
// Panel and the detached helper see these files through the same data mount.
// The kernel releases the lease when its owner exits, including after a crash.
func lockUpdateFile(path string, try bool) (*os.File, error) {
	return openUpdateLock(path, try, false)
}

func openUpdateLock(path string, try, shared bool) (*os.File, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(path+".lock", os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err := lockUpdateHandle(f, try, shared); err != nil {
		_ = f.Close()
		return nil, err
	}
	return f, nil
}
