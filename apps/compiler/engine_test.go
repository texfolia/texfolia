package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestCompileRequestValidation(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	valid := sources(map[string]string{"main.tex": "hello", "image.png": "\x00\x01\x02\xff"})
	if response := valid.send(t, handler); response.Code != 200 {
		t.Fatalf("valid project rejected: %d %s", response.Code, response.Body)
	}
	for name, request := range map[string]compileRequest{
		"unknown engine": source("hello").with(func(c *compileRequest) { c.job.Engine = "tectonic" }),
		"project ID":     source("hello").with(func(c *compileRequest) { c.job.ProjectID = "../other" }),
		"main file path": source("hello").with(func(c *compileRequest) { c.job.MainFile = "../main.tex" }),
		"not TeX":        source("hello").with(func(c *compileRequest) { c.job.MainFile = "main.txt" }),
	} {
		if response := request.send(t, handler); response.Code != 400 {
			t.Fatalf("%s accepted: %d %s", name, response.Code, response.Body)
		}
	}
	for header, value := range map[string]string{"X-Compile-Id": "../../escape", "X-Compile-Priority": "10", "X-Compile-Timeout-Ms": "300001"} {
		request := valid.http(t, "")
		request.Header.Set(header, value)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != 400 {
			t.Fatalf("invalid %s accepted: %d", header, response.Code)
		}
	}
	request := valid.http(t, "")
	request.Header.Set("Content-Type", "application/x-tar")
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != 415 {
		t.Fatalf("content type: %d", response.Code)
	}
	request = valid.http(t, "")
	request.Body = io.NopCloser(strings.NewReader(`{"projectId":"` + testProject + `","engine":"pdflatex","mainFile":"main.tex","files":{}}`))
	response = httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != 400 {
		t.Fatalf("a job with unknown fields was accepted: %d", response.Code)
	}
}

func TestSavedProjectsAreHeldToTheLimits(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	many := map[string]string{"main.tex": "hello"}
	for i := range maxSourceFiles {
		many["figures/"+strconv.Itoa(i)+".tex"] = strconv.Itoa(i)
	}
	for name, test := range map[string]struct {
		request compileRequest
		status  int
	}{
		"too many files":   {sources(many), 422},
		"no main file":     {source("hello").with(func(c *compileRequest) { c.job.MainFile = "other.tex" }), 422},
		"invalid path":     {sources(map[string]string{"main.tex": "hello", "OUT/x.tex": "x"}), 422},
		"too large":        {sources(map[string]string{"main.tex": "hello", "big": strings.Repeat("x", maxProjectBytes)}), 413},
		"missing in store": {source("hello"), 422},
	} {
		t.Run(name, func(t *testing.T) {
			if name == "missing in store" {
				testStorageOf(handler).save(testProject, test.request.files)
				store := testStorageOf(handler).sources
				store.mu.Lock()
				clear(store.objects)
				store.mu.Unlock()
				test.request.files = nil
			}
			response := test.request.send(t, handler)
			if response.Code != test.status || readResponse(t, handler, response.Body).result.Error == "" {
				t.Fatalf("%d, expected %d", response.Code, test.status)
			}
		})
	}
}

func TestCompilesAThousandFileProject(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	files := map[string]string{"main.tex": "main"}
	for i := range 999 {
		files["chapters/"+strings.Repeat("section-", 25)+strconv.Itoa(i)+".tex"] = strconv.Itoa(i)
	}
	if body, _ := json.Marshal(listing(testProject, files)); len(body) < 256*1024 {
		t.Fatalf("the listing is only %d bytes; use longer paths", len(body))
	}
	storage := testStorageOf(handler)
	storage.save(testProject, files)
	prewarmed := prewarm(t, handler, prewarmJob{ProjectID: testProject, Engine: "pdflatex", MainFile: "main.tex"})
	if prewarmed.Code != http.StatusNoContent {
		t.Fatalf("prewarm of 1,000 files: %d %s", prewarmed.Code, prewarmed.Body)
	}
	if gets := storage.sources.takeGets(); len(gets) != len(files) {
		t.Fatalf("prewarm downloaded %d of %d sources", len(gets), len(files))
	}
	response := sources(files).send(t, handler)
	if response.Code != 200 {
		t.Fatalf("1,000 files: %d %s", response.Code, response.Body)
	}
	if gets := storage.sources.takeGets(); len(gets) != 0 {
		t.Fatalf("the compile after the prewarm downloaded %d sources", len(gets))
	}
}

func TestJobsListTheirSources(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	storage := testStorageOf(handler)
	storage.save(testProject, map[string]string{"main.tex": "listed", "draft.tex": "x"})
	// The job compiles what it lists, not the project as last saved.
	listed := []sourceEntry{listing(testProject, map[string]string{"main.tex": "listed"})[0], {Path: "empty.tex"}}
	request := compileRequest{timeoutMs: 1000, job: job{ProjectID: testProject, Engine: "pdflatex", MainFile: "main.tex", Sources: listed}}
	response := request.send(t, handler)
	if response.Code != 200 {
		t.Fatalf("listed sources: %d %s", response.Code, response.Body)
	}
	if pdf := readResponse(t, handler, response.Body).entries["output.pdf"]; string(pdf) != "%PDF-1.5\nlisted" {
		t.Fatalf("compiled %q", pdf)
	}
	for name, entry := range map[string]sourceEntry{
		"another project": {Path: "main.tex", Key: "projects/" + otherID + "/sources/" + hashSource("listed"), Size: 6},
		"no hash":         {Path: "main.tex", Key: "projects/" + testProject + "/sources/main", Size: 6},
		"negative size":   {Path: "main.tex", Key: listed[0].Key, Size: -1},
	} {
		bad := request.with(func(c *compileRequest) { c.job.Sources = []sourceEntry{entry} })
		if response := bad.send(t, handler); response.Code != 400 {
			t.Fatalf("%s accepted: %d", name, response.Code)
		}
		if response := prewarm(t, handler, prewarmJob{ProjectID: testProject, Sources: []sourceEntry{entry}}); response.Code != 400 {
			t.Fatalf("prewarm with %s accepted: %d", name, response.Code)
		}
	}
	// The compiler has no other way to list a project.
	for _, body := range []string{
		`{"projectId":"` + testProject + `","engine":"pdflatex","mainFile":"main.tex"}`,
		`{"projectId":"` + testProject + `","engine":"pdflatex","mainFile":"main.tex","sources":null}`,
		`{"projectId":"` + testProject + `","engine":"pdflatex","mainFile":"main.tex","inlineSources":[{"path":"main.tex","content":"eA=="}]}`,
	} {
		httpRequest := request.http(t, "")
		httpRequest.Body = io.NopCloser(strings.NewReader(body))
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httpRequest)
		if response.Code != 400 {
			t.Fatalf("a job without sources was accepted: %d", response.Code)
		}
	}
	httpRequest := httptest.NewRequest(http.MethodPost, "/prewarm", strings.NewReader(`{"projectId":"`+testProject+`"}`))
	httpRequest.Header.Set("Authorization", "Bearer "+testToken)
	httpRequest.Header.Set("Content-Type", "application/json")
	response = httptest.NewRecorder()
	handler.ServeHTTP(response, httpRequest)
	if response.Code != 400 {
		t.Fatalf("a prewarm without sources was accepted: %d", response.Code)
	}
}

func TestCompileHTTP(t *testing.T) {
	handler, temp, _ := testEngine(t, 1)
	files := map[string]string{"-main.tex": "hello", "sections/hello.tex": "nested", "assets/data.bin": "\x00\x01\x02\xff"}
	request := sources(files).with(func(c *compileRequest) { c.job.MainFile, c.id = "-main.tex", "00000000-0000-4000-a000-000000000001" })
	response := request.send(t, handler)
	if response.Code != 200 || response.Header().Get("Cache-Control") != "no-store" || response.Header().Get("Content-Type") != "application/x-tar" {
		t.Fatalf("compile failed: %d %s", response.Code, response.Body)
	}
	parsed := readResponse(t, handler, response.Body)
	if !slices.Equal(parsed.order, []string{"output.pdf", "result.json"}) || parsed.result.PDF != "-main.pdf" {
		t.Fatalf("the PDF and the result are all the response holds: %v", parsed.order)
	}
	if !bytes.Equal(parsed.entries["output.pdf"], append([]byte("%PDF-1.5\nhellonested"), 0, 1, 2, 255)) {
		t.Fatalf("source or asset changed: %q", parsed.entries["output.pdf"])
	}
	if !bytes.Equal(parsed.artifact(t, "-main.pdf"), parsed.entries["output.pdf"]) || string(parsed.artifact(t, "-main.log")) != "transcript\n" {
		t.Fatal("the saved outputs differ from what TeX wrote")
	}
	for _, file := range parsed.result.Files {
		if file.Key != "projects/"+testProject+"/builds/00000000-0000-4000-a000-000000000001/"+file.Path {
			t.Fatalf("output saved at %s", file.Key)
		}
	}
	cache, found := testStorageOf(handler).artifacts.read(cacheKey(testProject, "pdflatex"))
	restored, err := unpackCache(bytes.NewReader(cache), "pdflatex")
	if !found || err != nil || !reflect.DeepEqual(restored, map[string][]byte{"-main.aux": []byte("aux\n")}) {
		t.Fatalf("invalid saved cache: %v %v", restored, err)
	}
	assertOnlyBlobs(t, temp, "hello", "nested", "\x00\x01\x02\xff")
}

type flushRecorder struct {
	*httptest.ResponseRecorder
	flushedBodies []string
}

func (w *flushRecorder) Flush() {
	w.flushedBodies = append(w.flushedBodies, w.Body.String())
	w.ResponseRecorder.Flush()
}

func TestPDFIsFlushedBeforeTheResult(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	testStorageOf(handler).save(testProject, map[string]string{"main.tex": "hello"})
	response := &flushRecorder{ResponseRecorder: httptest.NewRecorder()}
	handler.ServeHTTP(response, source("hello").http(t, ""))
	if response.Code != 200 || len(response.flushedBodies) < 2 {
		t.Fatalf("missing flushes: %d %d", response.Code, len(response.flushedBodies))
	}
	if !strings.Contains(response.flushedBodies[0], "%PDF-1.5") || strings.Contains(response.flushedBodies[0], "result.json") {
		t.Fatalf("PDF was not flushed first: %q", response.flushedBodies[0])
	}
	if len(response.flushedBodies[0])%512 != 0 {
		t.Fatal("the flushed PDF entry was not padded")
	}
}

func TestFailuresAndLimits(t *testing.T) {
	handler, temp, _ := testEngine(t, 1)
	for _, test := range []struct {
		input  string
		status int
	}{{"bad", 422}, {"large", 413}, {"bigout", 413}, {"missing", 500}, {"hello", 200}} {
		response := source(test.input).send(t, handler)
		if response.Code != test.status {
			t.Fatalf("%s: %d %s", test.input, response.Code, response.Body)
		}
		if test.status == 422 {
			parsed := readResponse(t, handler, response.Body)
			if parsed.result.Error != "LaTeX compilation failed" || !strings.Contains(parsed.result.Log, "invalidcommand") || string(parsed.artifact(t, "main.log")) != "invalidcommand\n" {
				t.Fatalf("failure lost its log: %+v", parsed)
			}
		}
		assertOnlyBlobs(t, temp, test.input)
	}
	response := source("logs").send(t, handler)
	if response.Code != 200 {
		t.Fatalf("log compile failed: %d", response.Code)
	}
	parsed := readResponse(t, handler, response.Body)
	if len(parsed.result.Log) > maxLogBytes+len("\n…\n") || !strings.Contains(parsed.result.Log, "START") || !strings.Contains(parsed.result.Log, "END") {
		t.Fatalf("diagnostic is unbounded or lost endpoints: %d bytes", len(parsed.result.Log))
	}
	if raw := parsed.artifact(t, "main.log"); len(raw) != 100008 {
		t.Fatalf("full generated log was truncated: %d", len(raw))
	}
}

func TestQueueTimeoutSaturationAndRecovery(t *testing.T) {
	handler, temp, marker := testService(t, testOptions{maxQueued: 1, queueWait: 100 * time.Millisecond})
	testStorageOf(handler).save(otherID, map[string]string{"main.tex": "hello"})
	first := make(chan *httptest.ResponseRecorder, 1)
	go func() {
		first <- source("slow").with(func(c *compileRequest) { c.timeoutMs = 400 }).send(t, handler)
	}()
	waitForFile(t, marker)
	other := func(c *compileRequest) { c.job.ProjectID, c.files = otherID, nil }
	waited := make(chan *httptest.ResponseRecorder, 1)
	go func() { waited <- source("hello").with(other).send(t, handler) }()
	deadline := time.Now().Add(time.Second)
	for handler.scheduler.queued() == 0 {
		if time.Now().After(deadline) {
			t.Fatal("the second compile did not wait")
		}
		time.Sleep(time.Millisecond)
	}
	if response := source("hello").with(other).send(t, handler); response.Code != 503 || rejectionCode(t, response) != "saturated" {
		t.Fatalf("a full queue accepted a compile: %d %s", response.Code, response.Body)
	}
	if response := <-waited; response.Code != 503 || rejectionCode(t, response) != "unavailable" || response.Header().Get("Retry-After") != "1" {
		t.Fatalf("a compile waited past its limit: %d %s", response.Code, response.Body)
	}
	health := httptest.NewRecorder()
	handler.ServeHTTP(health, httptest.NewRequest("GET", "/health", nil))
	if health.Code != 200 {
		t.Fatalf("health blocked by compile: %d", health.Code)
	}
	timedOut := <-first
	if timedOut.Code != 408 || readResponse(t, handler, timedOut.Body).result.Error != "Compilation timed out" {
		t.Fatalf("timeout: %d", timedOut.Code)
	}
	assertOnlyBlobs(t, temp, "slow")
	if response := source("hello").send(t, handler); response.Code != 200 {
		t.Fatalf("busy slot not released: %d", response.Code)
	}
}

func TestWaitingCompilesRunByPriorityThenAge(t *testing.T) {
	s := newScheduler([]*slot{{index: 0}}, 10)
	held, _, err := s.acquire(context.Background(), "running", 0)
	if err != nil {
		t.Fatal(err)
	}
	order := make(chan string, 3)
	for index, waiting := range []struct {
		affinity string
		priority int
	}{{"old-low", 1}, {"high", 5}, {"new-low", 1}} {
		go func() {
			granted, _, err := s.acquire(context.Background(), waiting.affinity, waiting.priority)
			if err != nil {
				t.Error(err)
				return
			}
			order <- waiting.affinity
			s.release(granted)
		}()
		for deadline := time.Now().Add(time.Second); s.queued() < index+1 && time.Now().Before(deadline); {
			time.Sleep(time.Millisecond)
		}
	}
	s.release(held)
	for _, expected := range []string{"high", "old-low", "new-low"} {
		if got := <-order; got != expected {
			t.Fatalf("ran %s, expected %s", got, expected)
		}
	}
}

func TestCompilesPreferTheSlotThatHoldsTheirSources(t *testing.T) {
	now := time.Now()
	s := newScheduler([]*slot{
		{index: 0, owner: "b", used: now.Add(-time.Minute)},
		{index: 1, owner: "a", used: now},
		{index: 2, owner: "c", used: now.Add(-time.Hour)},
	}, 0)
	for _, test := range []struct {
		affinity string
		slot     int
		outcome  string
	}{{"a", 1, outcomeAffinity}, {"d", 2, outcomeSpare}, {"e", 0, outcomeSpare}} {
		got, outcome, err := s.acquire(context.Background(), test.affinity, 0)
		if err != nil || got.index != test.slot || outcome != test.outcome {
			t.Fatalf("%s ran in slot %d (%s), expected %d (%s): %v", test.affinity, got.index, outcome, test.slot, test.outcome, err)
		}
	}
}

func TestEveryRequestNeedsTheToken(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	for _, authorization := range []string{"", "Bearer wrong", "Bearer " + testToken + "x", testToken} {
		for _, request := range []*http.Request{source("hello").http(t, ""), httptest.NewRequest("DELETE", "/compilations/"+compileIDs.next(), nil)} {
			request.Header.Set("Authorization", authorization)
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
			if response.Code != 401 || response.Header().Get("WWW-Authenticate") != "Bearer" {
				t.Fatalf("%s %s with %q: %d", request.Method, request.URL.Path, authorization, response.Code)
			}
		}
	}
	health := httptest.NewRecorder()
	handler.ServeHTTP(health, httptest.NewRequest("GET", "/health", nil))
	if health.Code != 200 {
		t.Fatalf("health needs no token: %d", health.Code)
	}
}

func TestEachEngineRunsItsLatexmkMode(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	for engine, mode := range engines {
		response := source("engine").with(func(c *compileRequest) { c.job.Engine = engine }).send(t, handler)
		parsed := readResponse(t, handler, response.Body)
		if response.Code != 200 || string(parsed.entries["output.pdf"]) != "%PDF-1.5 "+mode || responseTiming(t, response).Engine != engine {
			t.Fatalf("%s: %d %q", engine, response.Code, parsed.entries["output.pdf"])
		}
	}
}

func TestNestedMainFilesRunInTheirDirectory(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	// TeX can't create folders, so out/ already mirrors the ones \include
	// writes .aux files into, relative to the main file.
	request := sources(map[string]string{"paper/main.tex": "nested", "shared.tex": "shared", "paper/chapters/one.tex": "one", "paper/chapters/deep/two.tex": "two", "notes/x.tex": "x"}).with(func(c *compileRequest) { c.job.MainFile = "paper/main.tex" })
	response := request.send(t, handler)
	if response.Code != 200 {
		t.Fatalf("nested main: %d %s", response.Code, response.Body)
	}
	parsed := readResponse(t, handler, response.Body)
	if parsed.result.PDF != "main.pdf" || !strings.HasSuffix(string(parsed.entries["output.pdf"]), "/texfolia-run/source/paper") {
		t.Fatalf("nested main ran elsewhere: %+v %q", parsed.result, parsed.entries["output.pdf"])
	}
	parsed.artifact(t, "chapters/one.aux")
	parsed.artifact(t, "chapters/deep/two.aux")
}

func TestOutputsCannotPointOutsideTheProject(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	hostname, _ := os.ReadFile("/etc/hostname")
	for _, document := range []string{"escape", "escape-dir"} {
		response := source(document).send(t, handler)
		if response.Code == 200 || len(hostname) > 0 && bytes.Contains(response.Body.Bytes(), hostname) {
			t.Fatalf("%s: a link let the service read outside the project: %d", document, response.Code)
		}
	}
	if response := source("hello").send(t, handler); response.Code != 200 {
		t.Fatalf("the slot did not recover: %d", response.Code)
	}
}

func processGone(t *testing.T, marker string) {
	t.Helper()
	waitForFile(t, marker)
	deadline := time.Now().Add(2 * time.Second)
	for {
		raw, err := os.ReadFile(marker)
		if err != nil {
			t.Fatal(err)
		}
		pid, err := strconv.Atoi(strings.TrimSpace(string(raw)))
		if err == nil {
			// A process whose parent has gone may stay a zombie until it is reaped.
			stat, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/stat")
			if err != nil || strings.Contains(string(stat), ") Z ") {
				return
			}
		}
		if time.Now().After(deadline) {
			t.Fatal("a child of the compiler survived it")
		}
		time.Sleep(time.Millisecond)
	}
}

func TestChildrenNeverOutliveACompile(t *testing.T) {
	handler, _, marker := testEngine(t, 1)
	started := time.Now()
	response := source("child").with(func(c *compileRequest) { c.timeoutMs = 200 }).send(t, handler)
	if response.Code != 408 || time.Since(started) > 5*time.Second {
		t.Fatalf("a child held up its compile: %d after %v", response.Code, time.Since(started))
	}
	processGone(t, marker)
	if err := os.Remove(marker); err != nil {
		t.Fatal(err)
	}
	if response := source("orphan").send(t, handler); response.Code != 200 {
		t.Fatalf("orphan: %d", response.Code)
	}
	processGone(t, marker)
}

func TestCompilesOutlastTheServerWriteTimeout(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	testStorageOf(handler).save(testProject, map[string]string{"main.tex": "slow"})
	server := httptest.NewUnstartedServer(handler)
	server.Config.WriteTimeout = 50 * time.Millisecond
	server.Start()
	defer server.Close()
	response, err := server.Client().Do(source("slow").with(func(c *compileRequest) { c.timeoutMs = 300 }).http(t, server.URL))
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != 408 || readResponse(t, handler, response.Body).result.Error != "Compilation timed out" {
		t.Fatalf("slow compile: %d", response.StatusCode)
	}
}

func TestProcessLimits(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	response := source("limits").send(t, handler)
	if response.Code != 200 {
		t.Fatalf("limits: %d", response.Code)
	}
	limits := strings.Fields(string(readResponse(t, handler, response.Body).artifact(t, "limits.txt")))
	// ulimit reports KiB, and file sizes in blocks of 512 bytes or 1 KiB.
	if len(limits) != 3 || limits[0] != "2097152" || limits[1] != "131072" && limits[1] != "65536" || limits[2] != "0" {
		t.Fatalf("processes are not limited: %v", limits)
	}
	if response := source("huge").send(t, handler); response.Code != 422 {
		t.Fatalf("an oversized file was written: %d", response.Code)
	}
}

func TestCancellationsAreForgottenOldestFirst(t *testing.T) {
	c := &cancellations{ids: map[string]bool{}}
	for index := range maxCancellations + 1 {
		c.add(strconv.Itoa(index))
	}
	if c.take("0") || !c.take("1") || c.take("1") || !c.take(strconv.Itoa(maxCancellations)) {
		t.Fatal("cancellations were not forgotten oldest first")
	}
}

func TestStageTiming(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	for i, content := range []string{"hello", "bad"} {
		response := source(content).send(t, handler)
		timing := responseTiming(t, response)
		expected := "cold"
		if i > 0 {
			expected = "warm"
		}
		if timing.Engine != "pdflatex" || timing.Temperature != expected || timing.ContainerBootID == "" || timing.BootMs == nil {
			t.Fatalf("incorrect engine context: %+v", timing)
		}
		for _, duration := range []*float64{timing.InputPrepMs, timing.CompileMs, timing.OutputMs} {
			if duration == nil || *duration < 0 {
				t.Fatalf("missing stage timing: %+v", timing)
			}
		}
	}
}

func TestASlotFetchesOnlyTheSourcesItLacks(t *testing.T) {
	handler, temp, _ := testEngine(t, 1)
	store := testStorageOf(handler).sources
	files := map[string]string{"main.tex": "first", "sections/hello.tex": "nested", "assets/data.bin": "\x00\x01\xff"}
	if response := sources(files).send(t, handler); response.Code != 200 || len(store.takeGets()) != 3 {
		t.Fatalf("first compile: %d", response.Code)
	}
	files["main.tex"] = "second"
	response := sources(files).send(t, handler)
	if gets := store.takeGets(); response.Code != 200 || len(gets) != 1 || !strings.HasSuffix(gets[0], hashSource("second")) {
		t.Fatalf("an edit fetched %v", gets)
	}
	if responsePlacement(t, response).Outcome != outcomeAffinity || !strings.Contains(response.Body.String(), "secondnested\x00\x01\xff") {
		t.Fatalf("the edit compiled elsewhere or lost files: %s", response.Body)
	}
	assertOnlyBlobs(t, temp, "second", "nested", "\x00\x01\xff")
	// A rename and a duplicate reuse what the slot holds.
	files["renamed.bin"], files["copy.bin"] = "\x00\x01\xff", "\x00\x01\xff"
	delete(files, "sections/hello.tex")
	if response := sources(files).send(t, handler); response.Code != 200 || len(store.takeGets()) != 0 || strings.Contains(response.Body.String(), "nested") {
		t.Fatalf("rename and delete: %d", response.Code)
	}
}

func TestRetainedSourcesCannotBeChanged(t *testing.T) {
	handler, temp, _ := testEngine(t, 1)
	if response := source("tamper").send(t, handler); response.Code != 200 && os.Geteuid() != 0 {
		t.Fatalf("TeX wrote to a retained source: %d %s", response.Code, response.Body)
	}
	if response := source("hello").send(t, handler); response.Code != 200 {
		t.Fatal(response.Code)
	}
	path := blobPath(temp, "hello")
	if err := os.Chmod(path, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("corrupted"), 0600); err != nil {
		t.Fatal(err)
	}
	response := source("hello").send(t, handler)
	if response.Code != 200 || !strings.Contains(response.Body.String(), "%PDF-1.5\nhello") {
		t.Fatalf("a changed retained source was not fetched again: %d", response.Code)
	}
}

func TestAnotherProjectFindsNothing(t *testing.T) {
	handler, temp, _ := testEngine(t, 1)
	first := sources(map[string]string{"main.tex": "hello", "secret.tex": "private-a"})
	if response := first.send(t, handler); response.Code != 200 {
		t.Fatal(response.Code, response.Body)
	}
	second := source("hello").with(func(c *compileRequest) { c.job.ProjectID = otherID })
	if response := second.send(t, handler); response.Code != 200 || responsePlacement(t, response).Outcome != outcomeSpare {
		t.Fatalf("another project: %d", response.Code)
	}
	assertOnlyBlobs(t, temp, "hello")
}

func TestSlotsAreIndependent(t *testing.T) {
	handler, _, marker := testEngine(t, 2)
	done := make(chan int, 1)
	go func() {
		done <- source("slow").with(func(c *compileRequest) { c.timeoutMs = 400 }).send(t, handler).Code
	}()
	waitForFile(t, marker)
	other := source("hello").with(func(c *compileRequest) { c.job.ProjectID = otherID })
	if response := other.send(t, handler); response.Code != 200 {
		t.Fatalf("a busy slot blocked its neighbor: %d %s", response.Code, response.Body)
	}
	if code := <-done; code != 408 {
		t.Fatalf("a neighbor changed the running compile: %d", code)
	}
}

func cancelCompile(t *testing.T, handler *service, id string) {
	t.Helper()
	request := httptest.NewRequest("DELETE", "/compilations/"+id, nil)
	request.Header.Set("Authorization", "Bearer "+testToken)
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != 204 {
		t.Fatalf("cancel: %d", response.Code)
	}
}

func TestCancellation(t *testing.T) {
	handler, temp, marker := testEngine(t, 1)
	slow := source("slow").with(func(c *compileRequest) { c.timeoutMs, c.id = 10_000, compileIDs.next() })
	finished := make(chan int, 1)
	go func() { finished <- slow.send(t, handler).Code }()
	waitForFile(t, marker)
	cancelCompile(t, handler, slow.id)
	if code := <-finished; code != 409 {
		t.Fatalf("cancelled compile: %d", code)
	}
	assertOnlyBlobs(t, temp, "slow")
	// A cancel that overtakes its compile still wins, once.
	early := source("hello").with(func(c *compileRequest) { c.id = compileIDs.next() })
	cancelCompile(t, handler, early.id)
	if response := early.send(t, handler); response.Code != 409 {
		t.Fatalf("early cancel lost: %d", response.Code)
	}
	if response := early.send(t, handler); response.Code != 200 {
		t.Fatalf("a cancel outlived its compile: %d", response.Code)
	}
}

func TestCancelAWaitingCompile(t *testing.T) {
	handler, _, marker := testEngine(t, 1)
	slow := source("slow").with(func(c *compileRequest) { c.id, c.timeoutMs = compileIDs.next(), 2000 })
	running := make(chan struct{})
	go func() {
		defer close(running)
		slow.send(t, handler)
	}()
	waitForFile(t, marker)
	testStorageOf(handler).save(otherID, map[string]string{"main.tex": "hello"})
	waits := source("hello").with(func(c *compileRequest) { c.id, c.job.ProjectID, c.files = compileIDs.next(), otherID, nil })
	waited := make(chan *httptest.ResponseRecorder, 1)
	go func() { waited <- waits.send(t, handler) }()
	for handler.scheduler.queued() == 0 {
		time.Sleep(time.Millisecond)
	}
	cancelCompile(t, handler, waits.id)
	if response := <-waited; response.Code != 409 || rejectionCode(t, response) != "cancelled" {
		t.Fatalf("a cancelled compile kept waiting: %d %s", response.Code, response.Body)
	}
	if handler.scheduler.queued() != 0 {
		t.Fatal("a cancelled compile stayed in the queue")
	}
	cancelCompile(t, handler, slow.id)
	<-running
}

func TestTheCacheLivesInStorage(t *testing.T) {
	handler, _, _ := testEngine(t, 1)
	store := testStorageOf(handler).artifacts
	archive, err := packCache(map[string][]byte{"main.aux": []byte("cached aux")}, "pdflatex")
	if err != nil {
		t.Fatal(err)
	}
	put := func(key string, content []byte) {
		store.mu.Lock()
		store.objects[key] = content
		store.mu.Unlock()
	}
	put(cacheKey(testProject, "pdflatex"), []byte("corrupt"))
	if response := source("hello").send(t, handler); response.Code != 200 || responseTiming(t, response).ArchiveStatus != "invalid" {
		t.Fatalf("a corrupt cache must cost only a cold compile: %d", response.Code)
	}
	// Another project takes the slot, so the next compile reads the cache.
	if response := source("hello").with(func(c *compileRequest) { c.job.ProjectID = otherID }).send(t, handler); response.Code != 200 {
		t.Fatal(response.Code)
	}
	put(cacheKey(testProject, "pdflatex"), archive)
	response := source("cache").send(t, handler)
	timing := responseTiming(t, response)
	if response.Code != 200 || timing.ArchiveStatus != "restored" || !timing.CacheUsed || timing.ArchiveBytes != int64(len(archive)) {
		t.Fatalf("compile did not use the saved cache: %d %+v", response.Code, timing)
	}
	saved, _ := store.read(cacheKey(testProject, "pdflatex"))
	if restored, err := unpackCache(bytes.NewReader(saved), "pdflatex"); err != nil || !bytes.Equal(restored["custom/data.bin"], []byte{0, 1, 2, 255}) {
		t.Fatalf("the next cache was not saved: %v %v", restored, err)
	}
	if response := source("cache").send(t, handler); response.Code != 200 || responseTiming(t, response).ArchiveStatus != "warm" {
		t.Fatal("a warm slot did not reuse its cache")
	}
	clean := source("cache").with(func(c *compileRequest) { c.job.Clean = true })
	if response := clean.send(t, handler); response.Code != 422 {
		t.Fatal("a clean compile used the cache")
	}
	store.takeGets()
	xelatex := source("cache").with(func(c *compileRequest) { c.job.Engine = "xelatex" })
	if response := xelatex.send(t, handler); response.Code != 422 || !slices.Contains(store.takeGets(), cacheKey(testProject, "xelatex")) {
		t.Fatal("another engine used this engine's cache")
	}
}

func TestSandboxKeepsSlotsApart(t *testing.T) {
	if os.Geteuid() != 0 {
		t.Skip("starting TeX as each slot's account needs root")
	}
	handler, work, marker := testService(t, testOptions{slots: 2, maxQueued: 10, uidBase: 30_000})
	owner := sources(map[string]string{"main.tex": "hello", "secret.tex": "SECRET-A"})
	if response := owner.send(t, handler); response.Code != 200 {
		t.Fatalf("owner: %d %s", response.Code, response.Body)
	}
	spy := source("spy").with(func(c *compileRequest) { c.job.ProjectID = otherID })
	response := spy.send(t, handler)
	if response.Code != 200 {
		t.Fatalf("spy: %d %s", response.Code, response.Body)
	}
	found := string(readResponse(t, handler, response.Body).artifact(t, "spy.txt"))
	if strings.Contains(found, "SECRET-A") || strings.Contains(found, "slot-0") {
		t.Fatalf("one slot read another: %q", found)
	}
	if strings.TrimSpace(found) != "30001" {
		t.Fatalf("TeX ran as %q, not the slot's account", found)
	}
	// A new session escapes the process group, but not the account.
	if response := source("daemon").with(func(c *compileRequest) { c.job.ProjectID = otherID }).send(t, handler); response.Code != 200 {
		t.Fatalf("daemon: %d", response.Code)
	}
	processGone(t, marker)
	if info, err := os.Stat(blobPath(work, "SECRET-A")); err != nil || info.Mode().Perm() != 0440 {
		t.Fatalf("a retained source is writable or missing: %v %v", info, err)
	}
}
