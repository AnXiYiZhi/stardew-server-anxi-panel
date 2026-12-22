//go:build !windows

package updater

import (
	"errors"
	"os"

	"golang.org/x/sys/unix"
)

func lockUpdateHandle(f *os.File, try, shared bool) error {
	flags := unix.LOCK_EX
	if shared {
		flags = unix.LOCK_SH
	}
	if try {
		flags |= unix.LOCK_NB
	}
	for {
		err := unix.Flock(int(f.Fd()), flags)
		if errors.Is(err, unix.EINTR) {
			continue
		}
		if errors.Is(err, unix.EWOULDBLOCK) {
			return errUpdateBusy
		}
		return err
	}
}

func atomicReplaceFile(source, target string) error { return os.Rename(source, target) }
