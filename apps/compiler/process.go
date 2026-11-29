package main

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

const (
	// LuaTeX and XeTeX need more address space than pdfTeX for large fonts.
	maxProcessBytes = 2 * 1024 * 1024 * 1024
	// Every accepted output is smaller, and so is every file TeX Live reads.
	maxFileBytes = 64 * 1024 * 1024
	// latexmk, its engine, and biber or makeindex, with room to spare.
	maxSandboxProcesses = 64
)

// The syscall package leaves out RLIMIT_NPROC, which counts per account.
const rlimitNproc = 6

// sandbox is the account that one slot's TeX runs as. Its files are readable
// by no other slot, and nothing it starts outlives the compile.
type sandbox struct {
	uid, gid int
}

// limitedCommand is a command for untrusted input. It leads a process group, so
// that stopping it also stops what it started.
func limitedCommand(ctx context.Context, box *sandbox, name string, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if box != nil {
		cmd.SysProcAttr.Credential = &syscall.Credential{Uid: uint32(box.uid), Gid: uint32(box.gid), Groups: []uint32{}}
	}
	cmd.Cancel = func() error { return killGroup(cmd.Process.Pid) }
	cmd.WaitDelay = time.Second
	return cmd
}

// runLimited runs a limitedCommand. Go cannot set limits between fork and exec,
// so they are set as soon as the process exists: before it can have read any
// input, and before it can have started a child that would not inherit them.
func runLimited(cmd *exec.Cmd, box *sandbox) error {
	if err := cmd.Start(); err != nil {
		return err
	}
	limits := map[int]uint64{syscall.RLIMIT_AS: maxProcessBytes, syscall.RLIMIT_FSIZE: maxFileBytes, syscall.RLIMIT_CORE: 0}
	if box != nil {
		limits[rlimitNproc] = maxSandboxProcesses
	}
	var limitErr error
	for resource, limit := range limits {
		if err := limitProcess(cmd.Process.Pid, resource, limit); err != nil && !errors.Is(err, syscall.ESRCH) {
			limitErr = err
			_ = killGroup(cmd.Process.Pid)
		}
	}
	err := cmd.Wait()
	// Nothing a command started may outlive it, even in a session of its own.
	_ = killGroup(cmd.Process.Pid)
	box.reap()
	if limitErr != nil {
		return os.NewSyscallError("prlimit", limitErr)
	}
	return err
}

func killGroup(pid int) error {
	err := syscall.Kill(-pid, syscall.SIGKILL)
	if errors.Is(err, syscall.ESRCH) {
		return os.ErrProcessDone
	}
	return err
}

func limitProcess(pid, resource int, limit uint64) error {
	value := syscall.Rlimit{Cur: limit, Max: limit}
	_, _, errno := syscall.RawSyscall6(syscall.SYS_PRLIMIT64, uintptr(pid), uintptr(resource), uintptr(unsafe.Pointer(&value)), 0, 0, 0)
	if errno != 0 {
		return errno
	}
	return nil
}

// reap kills every process of the sandbox account until none is left.
func (box *sandbox) reap() {
	if box == nil {
		return
	}
	for range 100 {
		found := false
		entries, _ := os.ReadDir("/proc")
		for _, entry := range entries {
			pid, err := strconv.Atoi(entry.Name())
			if err != nil || processUID(pid) != box.uid {
				continue
			}
			found = true
			_ = syscall.Kill(pid, syscall.SIGKILL)
		}
		if !found {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
}

func processUID(pid int) int {
	status, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/status")
	if err != nil {
		return -1
	}
	for line := range strings.Lines(string(status)) {
		if fields := strings.Fields(line); len(fields) > 1 && fields[0] == "Uid:" {
			uid, err := strconv.Atoi(fields[1])
			if err != nil {
				return -1
			}
			return uid
		}
	}
	return -1
}

// mkdir makes a directory that only the sandbox account can use.
func (box *sandbox) mkdir(path string) error {
	if err := os.MkdirAll(path, 0700); err != nil {
		return err
	}
	return box.own(path)
}

// own gives one file or directory to the sandbox account.
func (box *sandbox) own(path string) error {
	if box == nil {
		return nil
	}
	return os.Lchown(path, box.uid, box.gid)
}

// ownTree gives a directory and everything in it to the sandbox account.
func (box *sandbox) ownTree(root string) error {
	if box == nil {
		return nil
	}
	return filepath.WalkDir(root, func(path string, _ fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		return box.own(path)
	})
}

// share lets the sandbox account read a file the service keeps, never change it.
func (box *sandbox) share(path string) error {
	if box == nil {
		return os.Chmod(path, 0400)
	}
	if err := os.Lchown(path, 0, box.gid); err != nil {
		return err
	}
	return os.Chmod(path, 0440)
}

// private makes a directory the sandbox account may pass through but not list
// or change, so it cannot move what the service later reads.
func (box *sandbox) private(path string) error {
	mode := os.FileMode(0700)
	if box != nil {
		mode = 0711
	}
	if err := os.MkdirAll(path, mode); err != nil {
		return err
	}
	return os.Chmod(path, mode)
}
