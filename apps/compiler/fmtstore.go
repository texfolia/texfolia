package main

import (
	"container/list"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const (
	// Cloud Run's disk is memory-backed tmpfs, so this caps RAM across all slots.
	maxFmtStoreBytes = 256 * 1024 * 1024
	maxFailedFmts    = 1024
	failedFmtTTL     = time.Hour
	maxPreambleScans = 4096
)

// fmtStore keeps content-addressed .fmt binaries shared across slots. Slots
// hard-link into their own format folder so LRU eviction never unlinks a file
// out from under a running TeX process.
type fmtStore struct {
	dir string

	mu          sync.Mutex
	entries     map[string]*fmtEntry
	recent      *list.List
	bytes       int64
	max         int64
	failed      map[string]time.Time
	failedOrder []string
	building    map[string]bool
	scans       map[string]preambleScan
}

type fmtEntry struct {
	key  string
	path string
	size int64
	elem *list.Element
}

func fmtKey(engine, hash string) string { return engine + "-" + hash }

func newFmtStore(dir string, sandboxed bool) (*fmtStore, error) {
	if err := os.RemoveAll(dir); err != nil {
		return nil, err
	}
	if err := serviceDir(dir, sandboxed); err != nil {
		return nil, err
	}
	return &fmtStore{
		dir:      dir,
		entries:  map[string]*fmtEntry{},
		recent:   list.New(),
		max:      maxFmtStoreBytes,
		failed:   map[string]time.Time{},
		building: map[string]bool{},
		scans:    map[string]preambleScan{},
	}, nil
}

func (f *fmtStore) lookup(key string) (string, bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	entry, ok := f.entries[key]
	if !ok {
		return "", false
	}
	f.recent.MoveToFront(entry.elem)
	return entry.path, true
}

func (f *fmtStore) put(key string, data []byte) (string, error) {
	if len(data) == 0 || int64(len(data)) > f.max {
		return "", errors.New("format size out of bounds")
	}
	target := filepath.Join(f.dir, key+".fmt")
	file, err := os.CreateTemp(f.dir, ".put-*")
	if err != nil {
		return "", err
	}
	tmp := file.Name()
	_, err = file.Write(data)
	if closeErr := file.Close(); err == nil {
		err = closeErr
	}
	// Sandboxed slots run under separate UIDs and read the shared format by hash
	// through a non-listable directory.
	if err == nil {
		err = os.Chmod(tmp, 0444)
	}
	if err == nil {
		err = os.Rename(tmp, target)
	}
	if err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	if old, ok := f.entries[key]; ok {
		f.bytes -= old.size
		f.recent.Remove(old.elem)
	}
	entry := &fmtEntry{key: key, path: target, size: int64(len(data))}
	entry.elem = f.recent.PushFront(entry)
	f.entries[key] = entry
	f.bytes += entry.size
	for f.bytes > f.max {
		oldest := f.recent.Back().Value.(*fmtEntry)
		if oldest == entry {
			break
		}
		f.removeLocked(oldest)
	}
	return target, nil
}

func (f *fmtStore) drop(key string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if entry, ok := f.entries[key]; ok {
		f.removeLocked(entry)
	}
}

func (f *fmtStore) removeLocked(entry *fmtEntry) {
	f.recent.Remove(entry.elem)
	delete(f.entries, entry.key)
	f.bytes -= entry.size
	_ = os.Remove(entry.path)
}

func (f *fmtStore) markFailed(key string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if _, seen := f.failed[key]; !seen {
		if len(f.failedOrder) >= maxFailedFmts {
			delete(f.failed, f.failedOrder[0])
			f.failedOrder = f.failedOrder[1:]
		}
		f.failedOrder = append(f.failedOrder, key)
	}
	f.failed[key] = time.Now()
}

func (f *fmtStore) hasFailed(key string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	at, ok := f.failed[key]
	return ok && time.Since(at) < failedFmtTTL
}

func (f *fmtStore) claimBuild(key string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.building[key] {
		return false
	}
	f.building[key] = true
	return true
}

func (f *fmtStore) finishBuild(key string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	delete(f.building, key)
}

func (f *fmtStore) scan(hash string, read func() ([]byte, error)) (preambleScan, error) {
	if f != nil && hash != "" {
		f.mu.Lock()
		cached, ok := f.scans[hash]
		f.mu.Unlock()
		if ok {
			return cached, nil
		}
	}
	data, err := read()
	if err != nil {
		return preambleScan{}, err
	}
	refs, incompatible := scanPreambleRefs(stripAllTeXComments(data))
	scanned := preambleScan{refs: refs, incompatible: incompatible}
	if f != nil && hash != "" {
		f.mu.Lock()
		if len(f.scans) >= maxPreambleScans {
			clear(f.scans)
		}
		f.scans[hash] = scanned
		f.mu.Unlock()
	}
	return scanned, nil
}

func (f *fmtStore) close() error {
	f.mu.Lock()
	defer f.mu.Unlock()
	clear(f.entries)
	f.recent.Init()
	f.bytes = 0
	return os.RemoveAll(f.dir)
}
