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

// The program that starts untrusted commands: this one, through execLimited.
// Tests replace it with a copy the sandbox accounts can run.
var limiter, _ = os.Executable()

const limitedSubcommand = "exec-limited"

// execLimited exits with this when it cannot start the command at all.
const limiterFailed = 125

// limitedCommand is a command for untrusted input. This program starts it
// through execLimited, so the limits hold before the command runs. It leads a
// process group, so that stopping it also stops what it started.
func limitedCommand(ctx context.Context, box *sandbox, name string, args ...string) *exec.Cmd {
	processes := "0"
	if box != nil {
		processes = strconv.Itoa(maxSandboxProcesses)
	}
	cmd := exec.CommandContext(ctx, limiter, append([]string{limitedSubcommand, processes, name}, args...)...)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if box != nil {
		cmd.SysProcAttr.Credential = &syscall.Credential{Uid: uint32(box.uid), Gid: uint32(box.gid), Groups: []uint32{}}
	}
	cmd.Cancel = func() error { return killGroup(cmd.Process.Pid) }
	cmd.WaitDelay = time.Second
	return cmd
}

// execLimited is this program as `exec-limited <processes> <name> <args>`: it
// lowers its own limits, which needs no privilege, then becomes the command.
// Go cannot set limits between fork and exec, and Docker denies setting them on
// another account's process.
func execLimited(args []string) error {
	if len(args) < 2 {
		return errors.New("usage: exec-limited <processes> <name> [args]")
	}
	processes, err := strconv.ParseUint(args[0], 10, 64)
	if err != nil {
		return err
	}
	limits := map[int]uint64{syscall.RLIMIT_AS: maxProcessBytes, syscall.RLIMIT_FSIZE: maxFileBytes, syscall.RLIMIT_CORE: 0}
	if processes > 0 {
		limits[rlimitNproc] = processes
	}
	for resource, limit := range limits {
		if err := syscall.Setrlimit(resource, &syscall.Rlimit{Cur: limit, Max: limit}); err != nil {
			return os.NewSyscallError("setrlimit", err)
		}
	}
	path, err := exec.LookPath(args[1])
	if err != nil {
		return err
	}
	return syscall.Exec(path, args[1:], os.Environ())
}

// runLimited runs a limitedCommand to its end.
func runLimited(cmd *exec.Cmd, box *sandbox) error {
	err := cmd.Run()
	// Nothing a command started may outlive it, even in a session of its own.
	if cmd.Process != nil {
		_ = killGroup(cmd.Process.Pid)
	}
	box.reap()
	return err
}

func killGroup(pid int) error {
	err := syscall.Kill(-pid, syscall.SIGKILL)
	if errors.Is(err, syscall.ESRCH) {
		return os.ErrProcessDone
	}
	return err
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
