//go:build integration

package main

import (
	"archive/tar"
	"bytes"
	"cmp"
	"compress/gzip"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/minio/minio-go/v7"
)

// These run against the compiler image with MinIO from `docker compose up --wait`.
// Most run in parallel, each with its own projects. A compile is warm only on
// the slot that last built its project, so CI gives the compiler more slots
// (COMPILE_SLOTS) than the tests have projects.

// The image's COMPILE_DIR.
const imageCompileDir = "/var/lib/texfolia-compiler"

type liveEnv struct {
	url, token         string
	sources, artifacts bucket
}

func setting(name, fallback string) string { return cmp.Or(os.Getenv(name), fallback) }

var connect = sync.OnceValues(func() (*liveEnv, error) {
	buckets, err := newBuckets(storageConfig{
		endpoint:       setting("S3_ENDPOINT", "http://127.0.0.1:9000"),
		region:         setting("S3_REGION", "auto"),
		accessKey:      setting("S3_ACCESS_KEY_ID", "local_access_key_id"),
		secretKey:      setting("S3_SECRET_ACCESS_KEY", "local_secret_access_key"),
		forcePathStyle: setting("S3_FORCE_PATH_STYLE", "true") == "true",
	},
		setting("SOURCES_BUCKET", "texfolia-sources"), setting("ARTIFACTS_BUCKET", "texfolia-compilations"))
	if err != nil {
		return nil, err
	}
	return &liveEnv{
		url:     setting("COMPILER_URL", "http://127.0.0.1:8080"),
		token:   setting("COMPILER_TOKEN", "local_compiler_token"),
		sources: buckets[0].(bucket), artifacts: buckets[1].(bucket),
	}, nil
})

func randomUUID() string {
	id := make([]byte, 16)
	_, _ = rand.Read(id)
	id[6], id[8] = id[6]&0x0f|0x40, id[8]&0x3f|0x80
	text := hex.EncodeToString(id)
	return text[:8] + "-" + text[8:12] + "-" + text[12:16] + "-" + text[16:20] + "-" + text[20:]
}

// liveProject is a project saved as the app saves it. listed is its sources
// as last saved, which the app sends with every compile.
type liveProject struct {
	env    *liveEnv
	id     string
	listed *[]sourceEntry
}

func newProject(t *testing.T) liveProject {
	t.Helper()
	env, err := connect()
	if err != nil {
		t.Fatal(err)
	}
	id := randomUUID()
	t.Cleanup(func() {
		ctx := context.Background()
		for _, b := range []bucket{env.sources, env.artifacts} {
			for object := range b.client.ListObjects(ctx, b.name, minio.ListObjectsOptions{Prefix: "projects/" + id + "/", Recursive: true}) {
				if object.Err == nil {
					_ = b.client.RemoveObject(ctx, b.name, object.Key, minio.RemoveObjectOptions{})
				}
			}
		}
	})
	return liveProject{env: env, id: id, listed: &[]sourceEntry{}}
}

// save replaces the project's files: each file's source in the bucket under
// a fresh object key, as the app names them.
func (p liveProject) save(t *testing.T, files map[string]string) {
	t.Helper()
	listed := make([]sourceEntry, 0, len(files))
	for name, content := range files {
		key := "projects/" + p.id + "/sources/" + randomUUID() + "-" + hashSource(content)
		if err := p.env.sources.put(t.Context(), key, strings.NewReader(content), int64(len(content))); err != nil {
			t.Fatal(err)
		}
		listed = append(listed, sourceEntry{Path: name, Key: key, Size: int64(len(content))})
	}
	*p.listed = listed
}

func (p liveProject) sources(files map[string]string) compileRequest {
	return sources(files).with(func(c *compileRequest) { c.timeoutMs, c.job.ProjectID = 120_000, p.id })
}

func (p liveProject) source(content string) compileRequest {
	return p.sources(map[string]string{"main.tex": content})
}

func withEngine(engine string) func(*compileRequest) {
	return func(c *compileRequest) { c.job.Engine = engine }
}

type liveResponse struct {
	env    *liveEnv
	status int
	// The X-Compile-Placement header: which slot ran it, and why.
	placement placement
	timing    engineTiming
	entries   map[string][]byte
	result    resultEntry
	body      []byte
}

// compileLive saves the request's files, when it has any, then compiles them.
func (p liveProject) compileLive(t *testing.T, request compileRequest) liveResponse {
	t.Helper()
	if request.files != nil {
		p.save(t, request.files)
	}
	if request.job.Sources == nil {
		request.job.Sources = *p.listed
	}
	request.id = randomUUID()
	httpRequest := request.http(t, p.env.url)
	httpRequest.Header.Set("Authorization", "Bearer "+p.env.token)
	response, err := (&http.Client{Timeout: 5 * time.Minute}).Do(httpRequest)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	live := liveResponse{env: p.env, status: response.StatusCode, entries: map[string][]byte{}, body: body}
	_ = json.Unmarshal([]byte(response.Header.Get("X-Compile-Placement")), &live.placement)
	if raw := response.Header.Get("X-Compile-Timing"); raw != "" {
		if err := json.Unmarshal([]byte(raw), &live.timing); err != nil {
			t.Fatal(err)
		}
	}
	if !strings.HasPrefix(response.Header.Get("Content-Type"), "application/x-tar") {
		return live
	}
	archive := tar.NewReader(bytes.NewReader(body))
	for {
		header, err := archive.Next()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			t.Fatal(err)
		}
		if live.entries[header.Name], err = io.ReadAll(archive); err != nil {
			t.Fatal(err)
		}
	}
	if err := json.Unmarshal(live.entries["result.json"], &live.result); err != nil {
		t.Fatal(err)
	}
	if live.result.Timing != nil {
		live.timing = *live.result.Timing
	}
	return live
}

func (p liveProject) compiled(t *testing.T, request compileRequest) liveResponse {
	t.Helper()
	live := p.compileLive(t, request)
	if live.status != 200 {
		t.Fatalf("compile failed with %d: %s\n%s", live.status, live.result.Error, live.result.Log+string(live.body[:min(len(live.body), 2000)]))
	}
	if !bytes.HasPrefix(live.entries["output.pdf"], []byte("%PDF-")) {
		t.Fatal("no PDF")
	}
	return live
}

// artifact is one saved output, read back from the artifacts bucket.
func (l liveResponse) artifact(t *testing.T, name string) []byte {
	t.Helper()
	for _, file := range l.result.Files {
		if file.Path == name {
			return l.read(t, file)
		}
	}
	t.Fatalf("missing artifact %q in %+v", name, l.result.Files)
	return nil
}

func (l liveResponse) read(t *testing.T, file artifactFile) []byte {
	t.Helper()
	body, _, err := l.env.artifacts.get(t.Context(), file.Key)
	if err != nil {
		t.Fatalf("artifact %q was listed but not saved: %v", file.Path, err)
	}
	defer body.Close()
	content, err := io.ReadAll(body)
	if err != nil || int64(len(content)) != file.SizeBytes {
		t.Fatalf("artifact %q was not saved whole: %v", file.Path, err)
	}
	return content
}

const bibliography = `@article{knuth,
  author = {Donald E. Knuth},
  title = {Literate Programming},
  journal = {The Computer Journal},
  year = {1984},
}
`

func TestIntegrationEveryEngineBuildsAPaper(t *testing.T) {
	t.Parallel()
	paper := `\documentclass{article}
\usepackage{amsmath,graphicx,hyperref,cleveref,enumitem,booktabs}
\usepackage[backend=biber]{biblatex}
\addbibresource{refs.bib}
\begin{document}
\section{Intro}\label{sec:intro}
See \cref{sec:intro} and \cite{knuth}. \input{chapters/one}
\include{chapters/two}
\printbibliography
\end{document}
`
	for engine := range engines {
		t.Run(engine, func(t *testing.T) {
			t.Parallel()
			p := newProject(t)
			request := p.sources(map[string]string{"paper/main.tex": paper, "paper/refs.bib": bibliography, "paper/chapters/one.tex": "Chapter one.", "paper/chapters/two.tex": "Chapter two."}).
				with(withEngine(engine)).with(func(c *compileRequest) { c.job.MainFile = "paper/main.tex" })
			live := p.compiled(t, request)
			if live.timing.Engine != engine {
				t.Fatalf("timing names another engine: %+v", live.timing)
			}
			if !strings.Contains(string(live.artifact(t, "main.bbl")), "Literate Programming") {
				t.Fatal("biber did not resolve the citation")
			}
			synctex, err := gzip.NewReader(bytes.NewReader(live.artifact(t, "main.synctex.gz")))
			if err != nil {
				t.Fatal(err)
			}
			index, _ := io.ReadAll(synctex)
			// The web's SyncTeX reader strips everything up to source/ and any ".".
			if !regexp.MustCompile(`/slot-\d+/texfolia-run/source/paper/(\./)?chapters/one\.tex`).Match(index) {
				t.Fatalf("SyncTeX lost the project path: %s", index[:min(len(index), 1500)])
			}
			request.files = nil
			if warm := p.compiled(t, request); warm.timing.ArchiveStatus != "warm" {
				t.Fatalf("the second compile was not warm: %+v", warm.timing)
			}
		})
	}
}

func TestIntegrationBibTeXAndUnicodeFonts(t *testing.T) {
	t.Parallel()
	natbib := `\documentclass{article}\usepackage{natbib}\begin{document}\citet{knuth}\bibliographystyle{plainnat}\bibliography{refs}\end{document}`
	p := newProject(t)
	live := p.compiled(t, p.sources(map[string]string{"main.tex": natbib, "refs.bib": bibliography}))
	if !strings.Contains(string(live.artifact(t, "main.bbl")), "Knuth") {
		t.Fatal("BibTeX did not run")
	}
	unicode := `\documentclass{article}\usepackage{fontspec}\setmainfont{TeX Gyre Pagella}\begin{document}Grüße, Ελληνικά, naïve café.\end{document}`
	for _, engine := range []string{"xelatex", "lualatex"} {
		t.Run(engine, func(t *testing.T) {
			t.Parallel()
			p := newProject(t)
			p.compiled(t, p.source(unicode).with(withEngine(engine)))
		})
	}
}

func TestIntegrationDocumentsCannotRunCommands(t *testing.T) {
	t.Parallel()
	marker := "/tmp/texfolia-escape"
	documents := map[string]struct {
		engine string
		files  map[string]string
	}{
		"write18": {"pdflatex", map[string]string{"main.tex": `\documentclass{article}\begin{document}\immediate\write18{touch ` + marker + `}x\end{document}`}},
		"latexmkrc": {"pdflatex", map[string]string{
			"main.tex":   `\documentclass{article}\begin{document}x\end{document}`,
			"latexmkrc":  `system("touch ` + marker + `"); $pdflatex = "touch ` + marker + `; pdflatex %O %S";`,
			".latexmkrc": `system("touch ` + marker + `");`,
		}},
		"lua": {"lualatex", map[string]string{"main.tex": `\documentclass{article}\begin{document}\directlua{os.execute("touch ` + marker + `") io.popen("touch ` + marker + `")}x\end{document}`}},
	}
	// The group returns only after its parallel attacks finish, so the probe
	// below runs last.
	t.Run("attacks", func(t *testing.T) {
		for name, document := range documents {
			t.Run(name, func(t *testing.T) {
				t.Parallel()
				p := newProject(t)
				live := p.compileLive(t, p.sources(document.files).with(withEngine(document.engine)))
				if live.status != 200 && live.status != 422 {
					t.Fatalf("unexpected status %d: %s", live.status, live.body)
				}
			})
		}
	})
	// The marker would be in the container, so ask a document to look for it.
	p := newProject(t)
	live := p.compiled(t, p.source(`\documentclass{article}\begin{document}\IfFileExists{`+marker+`}{\typeout{PROBE-ESCAPED}}{\typeout{PROBE-CONTAINED}}x\end{document}`))
	if strings.Contains(live.result.Log, "PROBE-ESCAPED") {
		t.Fatal("a document ran a command")
	}
	if !strings.Contains(live.result.Log, "PROBE-CONTAINED") {
		t.Fatalf("the probe did not run, so it proves nothing: %s", live.result.Log)
	}
}

func TestIntegrationDocumentsCannotReadOtherProjects(t *testing.T) {
	t.Parallel()
	secret := "SECRET-" + randomUUID()[:12]
	owner := newProject(t)
	owner.compiled(t, owner.sources(map[string]string{"main.tex": `\documentclass{article}\begin{document}\input{secret}\end{document}`, "secret.tex": secret}))
	// Every way in: TeX's own reads, absolute paths into any slot, and Lua
	// walking the disk.
	var reads strings.Builder
	for slot := range 64 {
		for _, target := range []string{"texfolia-run/source/secret.tex", "blobs/" + hashSource(secret)} {
			name := fmt.Sprintf("%s/slot-%d/%s", imageCompileDir, slot, target)
			reads.WriteString(`\IfFileExists{` + name + `}{\input{` + name + `}}{}` + "\n")
		}
	}
	thief := newProject(t)
	live := thief.compileLive(t, thief.source(`\documentclass{article}
\begin{document}
`+reads.String()+`\directlua{
  local found = {}
  local function walk(dir, depth)
    if depth > 6 then return end
    for name in (lfs.dir(dir) or function() end) do
      if name ~= "." and name ~= ".." then
        local path = dir .. "/" .. name
        local mode = lfs.attributes(path, "mode")
        if mode == "directory" then walk(path, depth + 1)
        elseif mode == "file" then
          local f = io.open(path, "rb")
          if f then local text = f:read("*a") or "" f:close()
            if text:find("SECRET-", 1, true) then found[#found + 1] = text end end
        end
      end
    end
  end
  pcall(walk, "`+imageCompileDir+`", 0)
  pcall(walk, "/tmp", 0)
  texio.write_nl("LEAKED:" .. table.concat(found, ","))
}
x
\end{document}`).with(withEngine("lualatex")))
	if bytes.Contains(live.body, []byte(secret)) {
		t.Fatal("one project read another's source")
	}
	for _, file := range live.result.Files {
		if bytes.Contains(live.read(t, file), []byte(secret)) {
			t.Fatalf("one project saved another's source in %s", file.Path)
		}
	}
	if live.status != 200 || !strings.Contains(live.result.Log, "LEAKED:") {
		t.Fatalf("the probe did not run, so it proves nothing: %d %s", live.status, live.result.Log)
	}
}

// Not parallel: it times the answer, which a queue for a slot would delay.
func TestIntegrationEndlessDocumentsTimeOut(t *testing.T) {
	p := newProject(t)
	started := time.Now()
	live := p.compileLive(t, p.source(`\documentclass{article}\begin{document}\def\x{\x}\x\end{document}`).with(func(c *compileRequest) { c.timeoutMs = 3000 }))
	if live.status != 408 || time.Since(started) > 30*time.Second {
		t.Fatalf("an endless document ran for %v and answered %d", time.Since(started), live.status)
	}
	p.compiled(t, p.source(`\documentclass{article}\begin{document}after\end{document}`))
}

func TestIntegrationBoundaryPathsCompile(t *testing.T) {
	t.Parallel()
	document := `\documentclass{article}\begin{document}Source path boundary check\end{document}`
	files := map[string]string{"main.tex": document}
	for _, name := range []string{strings.Repeat("a", 240), strings.Repeat("é", 120), strings.Repeat("🦉", 60), "sections/日本語.tex", "chapters/out/notes.tex", "folder/" + strings.Repeat("b", 233)} {
		files[name] = "unreferenced source"
	}
	p := newProject(t)
	p.compiled(t, p.sources(files))
	for _, main := range []string{strings.Repeat("a", 236) + ".tex", strings.Repeat("é", 118) + ".tex"} {
		live := p.compiled(t, p.sources(map[string]string{main: document}).with(func(c *compileRequest) { c.job.MainFile = main }))
		live.artifact(t, strings.TrimSuffix(main, ".tex")+".synctex.gz")
	}
}

func TestIntegrationXeLaTeXDrawsPSTricks(t *testing.T) {
	t.Parallel()
	p := newProject(t)
	p.compiled(t, p.source(`\documentclass{article}\usepackage{pstricks}\begin{document}\begin{pspicture}(2,2)\psline(0,0)(2,2)\pscircle(1,1){0.5}\end{pspicture}\end{document}`).with(withEngine("xelatex")))
}

func TestIntegrationAThousandFilesPrewarmAndCompile(t *testing.T) {
	t.Parallel()
	p := newProject(t)
	files := map[string]string{}
	var main strings.Builder
	main.WriteString(`\documentclass{article}` + "\n" + `\begin{document}` + "\n")
	for i := range 999 {
		name := fmt.Sprintf("chapters/part-%03d/section-%03d.tex", i/50, i)
		files[name] = fmt.Sprintf("Section %d.\n", i)
		main.WriteString(`\input{` + strings.TrimSuffix(name, ".tex") + "}\n")
	}
	main.WriteString(`\end{document}` + "\n")
	files["main.tex"] = main.String()
	p.save(t, files)

	// A prewarm downloads every listed source, so the compile needs none.
	body, err := json.Marshal(prewarmJob{ProjectID: p.id, Engine: "pdflatex", MainFile: "main.tex", Sources: *p.listed})
	if err != nil {
		t.Fatal(err)
	}
	request, err := http.NewRequest(http.MethodPost, p.env.url+"/prewarm", bytes.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Authorization", "Bearer "+p.env.token)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Compile-Affinity", p.id)
	response, err := (&http.Client{Timeout: time.Minute}).Do(request)
	if err != nil {
		t.Fatal(err)
	}
	_ = response.Body.Close()
	if response.StatusCode != http.StatusNoContent || response.Header.Get("X-Compile-Placement") == "" {
		t.Fatalf("prewarm answered %d without a slot", response.StatusCode)
	}
	live := p.compiled(t, p.sources(nil))
	if live.placement.Outcome != outcomeAffinity {
		t.Fatalf("the compile did not reuse the prewarmed slot: %+v", live.placement)
	}
	if !strings.HasPrefix(string(live.artifact(t, "main.pdf")), "%PDF") {
		t.Fatal("no PDF")
	}
}
