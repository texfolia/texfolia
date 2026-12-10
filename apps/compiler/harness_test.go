package main

import (
	"archive/tar"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
)

const (
	testToken   = "test-token-0123456789"
	testProject = "00000000-0000-4000-8000-000000000001"
	otherID     = "00000000-0000-4000-8000-000000000002"
)

// memoryObjects is a bucket in memory that counts its reads.
type memoryObjects struct {
	mu      sync.Mutex
	objects map[string][]byte
	gets    []string
	// putGate, when set, runs before each put stores its object.
	putGate func(key string)
}

func (m *memoryObjects) setPutGate(gate func(key string)) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.putGate = gate
}

func (m *memoryObjects) get(_ context.Context, key string) (io.ReadCloser, int64, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.gets = append(m.gets, key)
	content, found := m.objects[key]
	if !found {
		return nil, 0, errNotFound
	}
	return io.NopCloser(bytes.NewReader(content)), int64(len(content)), nil
}

func (m *memoryObjects) put(_ context.Context, key string, body io.Reader, size int64) error {
	content, err := io.ReadAll(body)
	if err != nil {
		return err
	}
	if int64(len(content)) != size {
		return errors.New("size does not match the body")
	}
	m.mu.Lock()
	gate := m.putGate
	m.mu.Unlock()
	if gate != nil {
		gate(key)
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.objects[key] = content
	return nil
}

func (m *memoryObjects) read(key string) ([]byte, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	content, found := m.objects[key]
	return content, found
}

func (m *memoryObjects) takeGets() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	gets := m.gets
	m.gets = nil
	return gets
}

// memoryListings is what the app would list: each project's saved sources.
type memoryListings struct {
	mu    sync.Mutex
	saved map[string][]sourceEntry
}

type testStorage struct {
	listings  *memoryListings
	sources   *memoryObjects
	artifacts *memoryObjects
}

func hashSource(content string) string {
	digest := sha256.Sum256([]byte(content))
	return hex.EncodeToString(digest[:])
}

// listing names each file by its hash, as the app lists a saved project.
func listing(projectID string, files map[string]string) []sourceEntry {
	entries := make([]sourceEntry, 0, len(files))
	for path, content := range files {
		entries = append(entries, sourceEntry{Path: path, Key: "projects/" + projectID + "/sources/" + hashSource(content), Size: int64(len(content))})
	}
	return entries
}

// save stores a project as the app does: each file under its hash.
func (s testStorage) save(projectID string, files map[string]string) {
	s.sources.mu.Lock()
	for _, content := range files {
		s.sources.objects["projects/"+projectID+"/sources/"+hashSource(content)] = []byte(content)
	}
	s.sources.mu.Unlock()
	s.listings.mu.Lock()
	s.listings.saved[projectID] = listing(projectID, files)
	s.listings.mu.Unlock()
}

// listed is the project's sources as last saved, as the app would send them.
func (s testStorage) listed(projectID string) []sourceEntry {
	s.listings.mu.Lock()
	defer s.listings.mu.Unlock()
	return append([]sourceEntry{}, s.listings.saved[projectID]...)
}

// prewarm asks the service to warm a slot for the project as last saved,
// unless the request lists its own sources.
func prewarm(t *testing.T, handler *service, request prewarmJob) *httptest.ResponseRecorder {
	t.Helper()
	if request.Sources == nil {
		request.Sources = testStorageOf(handler).listed(request.ProjectID)
	}
	body, err := json.Marshal(request)
	if err != nil {
		t.Fatal(err)
	}
	httpRequest := httptest.NewRequest(http.MethodPost, "/prewarm", bytes.NewReader(body))
	httpRequest.Header.Set("Authorization", "Bearer "+testToken)
	httpRequest.Header.Set("Content-Type", "application/json")
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httpRequest)
	return response
}

// One compile request. files, when set, is saved as the project first, and
// they are the sources the job lists unless it lists its own.
type compileRequest struct {
	id        string
	priority  int
	timeoutMs int64
	job       job
	files     map[string]string
}

var compileIDs atomicCounter

type atomicCounter struct {
	mu sync.Mutex
	n  int
}

func (c *atomicCounter) next() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.n++
	return "00000000-0000-4000-9000-" + strings.Repeat("0", 12-len(strconv.Itoa(c.n))) + strconv.Itoa(c.n)
}

func sources(files map[string]string) compileRequest {
	return compileRequest{timeoutMs: 1000, files: files, job: job{ProjectID: testProject, Engine: "pdflatex", MainFile: "main.tex"}}
}

func source(content string) compileRequest {
	return sources(map[string]string{"main.tex": content})
}

func (c compileRequest) with(change func(*compileRequest)) compileRequest {
	change(&c)
	return c
}

func (c compileRequest) http(t *testing.T, url string) *http.Request {
	t.Helper()
	if c.job.Sources == nil && c.files != nil {
		c.job.Sources = listing(c.job.ProjectID, c.files)
	}
	body, err := json.Marshal(c.job)
	if err != nil {
		t.Fatal(err)
	}
	request, err := http.NewRequest(http.MethodPost, url+"/compile", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	id := c.id
	if id == "" {
		id = compileIDs.next()
	}
	request.Header.Set("Authorization", "Bearer "+testToken)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Compile-Id", id)
	request.Header.Set("X-Compile-Priority", strconv.Itoa(c.priority))
	request.Header.Set("X-Compile-Timeout-Ms", strconv.FormatInt(c.timeoutMs, 10))
	return request
}

// send saves the request's files, then compiles them. Without files it
// compiles the project as last saved.
func (c compileRequest) send(t *testing.T, handler *service) *httptest.ResponseRecorder {
	t.Helper()
	if c.files != nil {
		testStorageOf(handler).save(c.job.ProjectID, c.files)
	} else if c.job.Sources == nil && c.job.InlineSources == nil {
		c.job.Sources = testStorageOf(handler).listed(c.job.ProjectID)
	}
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, c.http(t, ""))
	return response
}

type compileResponse struct {
	order   []string
	entries map[string][]byte
	result  resultEntry
	stored  *memoryObjects
}

// artifact is one saved output, read back from storage.
func (c compileResponse) artifact(t *testing.T, path string) []byte {
	t.Helper()
	for _, file := range c.result.Files {
		if file.Path == path {
			content, found := c.stored.read(file.Key)
			if !found || int64(len(content)) != file.SizeBytes {
				t.Fatalf("artifact %q was listed but not saved", path)
			}
			return content
		}
	}
	t.Fatalf("missing artifact %q in %+v", path, c.result.Files)
	return nil
}

func (c compileResponse) paths() []string {
	paths := []string{}
	for _, file := range c.result.Files {
		paths = append(paths, file.Path)
	}
	slices.Sort(paths)
	return paths
}

func readResponse(t *testing.T, handler *service, body io.Reader) compileResponse {
	t.Helper()
	// Leave a recorder's body for responseTiming to read again.
	if buffer, ok := body.(*bytes.Buffer); ok {
		body = bytes.NewReader(buffer.Bytes())
	}
	parsed := compileResponse{entries: map[string][]byte{}, stored: testStorageOf(handler).artifacts}
	archive := tar.NewReader(body)
	for {
		header, err := archive.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		content, err := io.ReadAll(archive)
		if err != nil {
			t.Fatal(err)
		}
		parsed.order = append(parsed.order, header.Name)
		parsed.entries[header.Name] = content
	}
	if err := json.Unmarshal(parsed.entries["result.json"], &parsed.result); err != nil {
		t.Fatal(err)
	}
	return parsed
}

// responseTiming reads timing from result.json, or from the header of an answer
// that has none.
func responseTiming(t *testing.T, response *httptest.ResponseRecorder) engineTiming {
	t.Helper()
	if response.Header().Get("Content-Type") != "application/x-tar" {
		var timing engineTiming
		if err := json.Unmarshal([]byte(response.Header().Get("X-Compile-Timing")), &timing); err != nil {
			t.Fatal(err)
		}
		return timing
	}
	archive := tar.NewReader(bytes.NewReader(response.Body.Bytes()))
	for {
		header, err := archive.Next()
		if err != nil {
			t.Fatalf("no result.json: %v", err)
		}
		if header.Name != "result.json" {
			continue
		}
		var entry resultEntry
		if err := json.NewDecoder(archive).Decode(&entry); err != nil || entry.Timing == nil {
			t.Fatalf("result.json has no timing: %v", err)
		}
		return *entry.Timing
	}
}

func responsePlacement(t *testing.T, response *httptest.ResponseRecorder) placement {
	t.Helper()
	var where placement
	if err := json.Unmarshal([]byte(response.Header().Get("X-Compile-Placement")), &where); err != nil {
		t.Fatal(err)
	}
	return where
}

func rejectionCode(t *testing.T, response *httptest.ResponseRecorder) string {
	t.Helper()
	var rejection struct{ Code string }
	if err := json.Unmarshal(response.Body.Bytes(), &rejection); err != nil {
		t.Fatalf("not a rejection: %d %s", response.Code, response.Body)
	}
	return rejection.Code
}

// fakeLatexmk stands in for TeX Live. It checks the command and environment
// the service gives every compile, then acts out the document's one word.
// $MARKER becomes a file the test watches.
const fakeLatexmk = `#!/bin/sh
set -eu
[ "$1" = -norc ]
case "$2" in -pdf|-pdfxe|-pdflua) ;; *) exit 98 ;; esac
[ "$3 $4 $5 $6 $7" = "-silent -interaction=nonstopmode -file-line-error -synctex=1 -no-shell-escape" ]
[ "$shell_escape" = f ] && [ "$openout_any" = p ] && [ "$openin_any" = a ] && [ "$max_print_line" = 10000 ]
[ -d "$TMPDIR" ] && [ -d "$HOME" ] && [ "$TEXMFVAR" = "$HOME/texmf-var" ]
echo private > "$TMPDIR/job-secret"
[ "${SERVICE_SECRET-unset}" = unset ]
[ "${COMPILER_TOKEN-unset}" = unset ]
out="${8#-outdir=}"
case "$9" in ./*) ;; *) exit 99 ;; esac
name="${9##*/}"
name="${name%.tex}"
text=$(cat "$9")
case "$text" in
cache) [ "$(cat "$out/main.aux")" = "cached aux" ]; mkdir -p "$out/custom"; printf 'cached aux' > "$out/main.aux"; printf '\000\001\002\377' > "$out/custom/data.bin"; printf '%%PDF-1.5' > "$out/$name.pdf"; echo transcript > "$out/$name.log" ;;
slow) touch "$MARKER"; exec sleep 5 ;;
child) sleep 60 & echo $! > "$MARKER"; wait ;;
orphan) sleep 60 >/dev/null 2>&1 & echo $! > "$MARKER"; printf '%%PDF-1.5' > "$out/$name.pdf" ;;
limits) printf '%%PDF-1.5' > "$out/$name.pdf"; { ulimit -v; ulimit -f; ulimit -c; } > "$out/limits.txt" ;;
huge) truncate -s 67108865 "$out/$name.pdf" ;;
stale) [ ! -f "$out/main.log" ] && [ -f "$out/main.aux" ] || printf unexpected > "$out/$name.log"; exit 1 ;;
outputs) printf '%%PDF-1.5' > "$out/$name.pdf"; echo transcript > "$out/$name.log"; echo sync > "$out/$name.synctex.gz"; echo aux > "$out/$name.aux"; echo xdv > "$out/$name.xdv" ;;
engine) printf '%%PDF-1.5 %s' "$2" > "$out/$name.pdf" ;;
spy) { id -u; cat "$WORK"/slot-0/texfolia-run/source/secret.tex "$WORK"/slot-0/blobs/* 2>/dev/null; ls "$WORK" 2>/dev/null; } > "$out/spy.txt" || true; printf '%%PDF-1.5' > "$out/$name.pdf" ;;
daemon) setsid sleep 60 >/dev/null 2>&1 < /dev/null & echo $! > "$MARKER"; printf '%%PDF-1.5' > "$out/$name.pdf" ;;
nested) [ "$(cat ../shared.tex)" = shared ] && [ ! -e "$out/paper" ] && [ ! -e "$out/notes" ]; printf '%%PDF-1.5 %s' "$(pwd)" > "$out/$name.pdf"; echo aux > "$out/chapters/one.aux"; echo aux > "$out/chapters/deep/two.aux" ;;
escape) ln -s /etc/hostname "$out/$name.pdf" ;;
escape-dir) rm -rf "$out"; ln -s /etc "$out" ;;
bad) echo 'undefined control sequence' >&2; echo 'invalidcommand' > "$out/$name.log"; exit 12 ;;
tamper) printf hijacked > main.tex && exit 1; printf '%%PDF-1.5' > "$out/$name.pdf" ;;
long-name) printf '%%PDF-1.5' > "$out/$name.pdf"; echo transcript > "$out/$name.log"; echo sync > "$out/$name.synctex.gz" ;;
missing) exit 0 ;;
large) truncate -s 20971521 "$out/$name.pdf" ;;
bigout) printf '%%PDF-1.5' > "$out/$name.pdf"; truncate -s 33554433 "$out/$name.aux" ;;
warns) printf '%%PDF-1.5' > "$out/$name.pdf"; printf '%s\n' '(./main.tex' "LaTeX Warning: Reference 'a' on page 1 undefined on input line 3." ')' > "$out/$name.log"; echo "Biber error: [7] Utils.pm:479> ERROR - BibTeX subsystem: /tmp/x/h_1.utf8, line 4, syntax error" >&2 ;;
errors) printf '%s\n' '(./main.tex' '! Undefined control sequence.' 'l.5 \foo' '      ' ')' > "$out/$name.log"; echo "from latexmk" >&2; exit 12 ;;
timeout) printf '%s\n' '(./main.tex' '! Undefined control sequence.' 'l.5 \foo' > "$out/$name.log"; exec sleep 5 ;;
midlog) printf '%%PDF-1.5' > "$out/$name.pdf"; { echo '(./main.tex'; head -c 400000 /dev/zero | tr '\000' x; echo; echo '! Undefined control sequence.'; echo 'l.7 \foo'; echo '      '; head -c 400000 /dev/zero | tr '\000' z; echo; echo ')'; } > "$out/$name.log" ;;
many) printf '%%PDF-1.5' > "$out/$name.pdf"; { echo '(./main.tex'; i=0; while [ $i -lt 1500 ]; do echo "LaTeX Warning: Reference 'r$i' on page 1 undefined on input line 3."; i=$((i+1)); done; echo '! Undefined control sequence.'; echo 'l.9 \foo'; echo '      '; echo ')'; } > "$out/$name.log" ;;
logs) head -c 100000 /dev/zero | tr '\000' x; head -c 100000 /dev/zero | tr '\000' y >&2; printf START > "$out/$name.log"; head -c 100000 /dev/zero | tr '\000' z >> "$out/$name.log"; printf END >> "$out/$name.log"; printf '%%PDF-1.5' > "$out/$name.pdf" ;;
*) printf '%%PDF-1.5\n' > "$out/$name.pdf"; cat "$9" >> "$out/$name.pdf"; if [ -f sections/hello.tex ]; then cat sections/hello.tex assets/data.bin >> "$out/$name.pdf"; fi; echo transcript > "$out/$name.log"; echo aux > "$out/$name.aux" ;;
esac
`

type testOptions struct {
	slots      int
	uidBase    int
	maxQueued  int
	queueWait  time.Duration
	useRealTeX bool
}

var storages sync.Map

func testStorageOf(s *service) testStorage {
	found, _ := storages.Load(s)
	return found.(testStorage)
}

// testService exercises process execution, filesystem isolation, storage and
// HTTP together without TeX Live.
func testService(t *testing.T, options testOptions) (*service, string, string) {
	t.Helper()
	bin, work, marker := t.TempDir(), filepath.Join(t.TempDir(), "work"), filepath.Join(t.TempDir(), "started")
	if !options.useRealTeX {
		script := strings.NewReplacer("$MARKER", marker, "$WORK", work).Replace(fakeLatexmk)
		if err := os.WriteFile(filepath.Join(bin, "latexmk"), []byte(script), 0755); err != nil {
			t.Fatal(err)
		}
		t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	}
	t.Setenv("SERVICE_SECRET", "must not reach TeX")
	if options.slots == 0 {
		options.slots = 1
	}
	if options.queueWait == 0 {
		options.queueWait = 10 * time.Second
	}
	if options.uidBase > 0 {
		// Sandbox accounts must reach the script, the work directory and the marker.
		for _, dir := range []string{filepath.Dir(bin), bin, filepath.Dir(work), filepath.Dir(marker)} {
			if err := os.Chmod(dir, 0777); err != nil {
				t.Fatal(err)
			}
		}
		// They cannot reach the test binary where go test builds it.
		self, err := os.ReadFile(limiter)
		if err != nil {
			t.Fatal(err)
		}
		copied := filepath.Join(bin, "limiter")
		if err := os.WriteFile(copied, self, 0755); err != nil {
			t.Fatal(err)
		}
		original := limiter
		limiter = copied
		t.Cleanup(func() { limiter = original })
	}
	store := testStorage{
		listings:  &memoryListings{saved: map[string][]sourceEntry{}},
		sources:   &memoryObjects{objects: map[string][]byte{}},
		artifacts: &memoryObjects{objects: map[string][]byte{}},
	}
	s, err := newService(config{token: testToken, slots: options.slots, maxQueued: options.maxQueued, queueWait: options.queueWait, workDir: work, uidBase: options.uidBase},
		storage{sources: store.sources, artifacts: store.artifacts})
	if err != nil {
		t.Fatal(err)
	}
	storages.Store(s, store)
	t.Cleanup(func() {
		if err := s.Close(); err != nil {
			t.Error(err)
		}
		storages.Delete(s)
		assertEmpty(t, work)
	})
	return s, work, marker
}

func testEngine(t *testing.T, slots int) (*service, string, string) {
	t.Helper()
	return testService(t, testOptions{slots: slots, maxQueued: 100})
}

func assertEmpty(t *testing.T, path string) {
	t.Helper()
	entries, err := os.ReadDir(path)
	if err != nil || len(entries) != 0 {
		t.Fatalf("temporary projects leaked: %v %v", entries, err)
	}
}

// Between compiles a slot holds only its own source blobs.
func assertOnlyBlobs(t *testing.T, work string, contents ...string) {
	t.Helper()
	expected := []string{}
	for _, content := range contents {
		expected = append(expected, hashSource(content))
	}
	found := []string{}
	blobs, err := filepath.Glob(filepath.Join(work, "slot-*", "blobs", "*"))
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range blobs {
		found = append(found, filepath.Base(path))
	}
	slices.Sort(expected)
	slices.Sort(found)
	if !slices.Equal(expected, found) {
		t.Fatalf("slot retained %v, expected %v", found, expected)
	}
}

func blobPath(work, content string) string {
	return filepath.Join(work, "slot-0", "blobs", hashSource(content))
}

func waitForFile(t *testing.T, path string) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for {
		if _, err := os.Stat(path); err == nil {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("compiler did not start")
		}
		time.Sleep(time.Millisecond)
	}
}

func (s *service) running(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.runs[id] != nil
}

// The test binary is also the limiter that starts each fake latexmk.
func TestMain(m *testing.M) {
	if len(os.Args) > 1 && os.Args[1] == "probe-network-socket" {
		if len(os.Args) > 2 && os.Args[2] == "restricted" {
			runtime.LockOSThread()
			if err := restrictTeXNetwork(); err != nil {
				_, _ = os.Stderr.WriteString(err.Error())
				os.Exit(2)
			}
		}
		fd, err := syscall.Socket(syscall.AF_INET, syscall.SOCK_STREAM, 0)
		if err != nil {
			_, _ = os.Stderr.WriteString(err.Error())
			os.Exit(1)
		}
		_ = syscall.Close(fd)
		os.Exit(0)
	}
	if len(os.Args) > 1 && os.Args[1] == limitedSubcommand {
		_, _ = os.Stderr.WriteString(execLimited(os.Args[2:]).Error())
		os.Exit(limiterFailed)
	}
	os.Exit(m.Run())
}
