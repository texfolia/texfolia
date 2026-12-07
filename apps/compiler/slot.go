package main

import (
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"time"
)

type blob struct {
	path     string
	size     int64
	modified time.Time
}

// A slot runs one compile at a time and keeps that caller's sources and cache
// for its next compile. A different affinity wipes the slot before TeX starts.
//
//	<dir>/blobs/<sha256>      retained sources, owned by the service
//	<dir>/home/               the sandbox's TEXMFVAR and font caches
//	<dir>/texfolia-run/source the project as TeX sees it, rebuilt per compile
type slot struct {
	index int
	dir   string
	box   *sandbox

	// The scheduler's view, guarded by its lock.
	busy  bool
	owner string
	used  time.Time

	// Only the compile holding the slot touches these.
	affinity    string
	blobs       map[string]blob
	cache       map[string][]byte
	cacheEngine string

	// Warm workspace state for in-place diffing on affinity hits.
	workspaceEngine   string
	workspaceFiles    map[string]string
	workspaceOutDirs  map[string]bool
	workspaceCleanOut []string
	// out/ holds a failed build's outputs; the next compile restores the cache.
	workspaceStaleOut bool

	// Precompiled preamble (.fmt) binaries in slot RAM, keyed by engine+":"+hash.
	fmtCache      map[string][]byte
	fmtCacheOrder []string
	fmtCacheBytes int64
}

func newSlot(workDir string, index, uidBase int) *slot {
	s := &slot{index: index, dir: filepath.Join(workDir, "slot-"+strconv.Itoa(index)), blobs: map[string]blob{}}
	if uidBase > 0 {
		s.box = &sandbox{uid: uidBase + index, gid: uidBase + index}
	}
	return s
}

func (s *slot) runDir() string { return filepath.Join(s.dir, "texfolia-run") }
func (s *slot) home() string   { return filepath.Join(s.dir, "home") }
func (s *slot) source() string { return filepath.Join(s.runDir(), "source") }

// assign prepares the slot for one affinity. Nothing of the previous owner may
// survive, so a failed wipe fails the compile and leaves the slot unassigned.
func (s *slot) assign(affinity string) error {
	if s.affinity == affinity {
		return nil
	}
	if err := s.wipe(); err != nil {
		return err
	}
	if err := serviceDir(s.dir, s.box != nil); err != nil {
		return err
	}
	if err := os.Mkdir(filepath.Join(s.dir, "blobs"), 0700); err != nil {
		return err
	}
	if err := s.box.mkdir(s.home()); err != nil {
		return err
	}
	s.affinity = affinity
	return nil
}

func (s *slot) resetWorkspace() {
	s.workspaceEngine = ""
	s.workspaceFiles = nil
	s.workspaceOutDirs = nil
	s.workspaceCleanOut = nil
	s.workspaceStaleOut = false
}

func (s *slot) wipe() error {
	s.box.reap()
	s.affinity, s.blobs, s.cache, s.cacheEngine = "", map[string]blob{}, nil, ""
	s.fmtCache, s.fmtCacheOrder, s.fmtCacheBytes = nil, nil, 0
	s.resetWorkspace()
	return os.RemoveAll(s.dir)
}

// storeBlob saves one source under its hash. Downloads run in parallel, so mu
// guards the slot's list of blobs.
func (s *slot) storeBlob(mu *sync.Mutex, hash string, content io.Reader) (err error) {
	path := filepath.Join(s.dir, "blobs", hash)
	_ = os.Remove(path)
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = os.Remove(path)
		}
	}()
	digest := sha256.New()
	_, err = io.Copy(io.MultiWriter(file, digest), content)
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if hex.EncodeToString(digest.Sum(nil)) != hash {
		return &httpError{status: 400, message: "Source hash mismatch"}
	}
	// TeX must not be able to change a retained source through its hard link.
	if err = s.box.share(path); err != nil {
		return err
	}
	stat, err := os.Stat(path)
	if err != nil {
		return err
	}
	mu.Lock()
	s.blobs[hash] = blob{path: path, size: stat.Size(), modified: stat.ModTime()}
	mu.Unlock()
	return nil
}

func (b blob) unchanged() bool {
	stat, err := os.Stat(b.path)
	return err == nil && stat.Mode().IsRegular() && stat.Size() == b.size && stat.ModTime().Equal(b.modified)
}

func (s *slot) dropChangedBlobs() {
	for hash, entry := range s.blobs {
		if !entry.unchanged() {
			_ = os.Remove(entry.path)
			delete(s.blobs, hash)
		}
	}
}

func (s *slot) keepBlobs(expected map[string]bool) {
	for hash, entry := range s.blobs {
		if !expected[hash] {
			_ = os.Remove(entry.path)
			delete(s.blobs, hash)
		}
	}
}
