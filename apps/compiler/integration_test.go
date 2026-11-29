//go:build integration

package main

import (
	"bytes"
	"compress/gzip"
	"image/png"
	"io"
	"net/http"
	"os"
	"regexp"
	"strings"
	"testing"
	"time"
)

// These run against the real image: go test -tags integration with
// COMPILER_URL and COMPILER_TOKEN set, as `turbo run dev --filter=compiler`
// starts it.

type liveResponse struct {
	status int
	timing string
	parsed compileResponse
	body   []byte
}

func compileLive(t *testing.T, request compileRequest) liveResponse {
	t.Helper()
	url := os.Getenv("COMPILER_URL")
	if url == "" {
		url = "http://127.0.0.1:8080"
	}
	token := os.Getenv("COMPILER_TOKEN")
	if token == "" {
		token = "local-compiler-token"
	}
	if request.timeoutMs == 1000 {
		request.timeoutMs = 120_000
	}
	httpRequest := request.http(t, url)
	httpRequest.Header.Set("Authorization", "Bearer "+token)
	response, err := (&http.Client{Timeout: 5 * time.Minute}).Do(httpRequest)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	live := liveResponse{status: response.StatusCode, timing: response.Header.Get("X-Compile-Timing"), body: body}
	if strings.HasPrefix(response.Header.Get("Content-Type"), "application/x-tar") {
		live.parsed = readResponse(t, bytes.NewReader(body))
	}
	return live
}

func compiled(t *testing.T, request compileRequest) liveResponse {
	t.Helper()
	live := compileLive(t, request)
	if live.status != 200 {
		t.Fatalf("compile failed with %d: %s\n%s", live.status, live.parsed.result.Error, live.parsed.result.Log+string(live.body[:min(len(live.body), 2000)]))
	}
	if !bytes.HasPrefix(live.parsed.entries["output.pdf"], []byte("%PDF-")) {
		t.Fatal("no PDF")
	}
	return live
}

func withEngine(engine string) func(*compileRequest) {
	return func(c *compileRequest) { c.manifest.Engine = engine }
}

const bibliography = `@article{knuth,
  author = {Donald E. Knuth},
  title = {Literate Programming},
  journal = {The Computer Journal},
  year = {1984},
}
`

func TestIntegrationEveryEngineBuildsAPaper(t *testing.T) {
	paper := `\documentclass{article}
\usepackage{amsmath,graphicx,hyperref,cleveref,enumitem,booktabs}
\usepackage[backend=biber]{biblatex}
\addbibresource{refs.bib}
\begin{document}
\section{Intro}\label{sec:intro}
See \cref{sec:intro} and \cite{knuth}. \input{chapters/one}
\printbibliography
\end{document}
`
	for engine := range engines {
		t.Run(engine, func(t *testing.T) {
			request := sources(map[string]string{"paper/main.tex": paper, "paper/refs.bib": bibliography, "paper/chapters/one.tex": "Chapter one."}).with(withEngine(engine)).with(func(c *compileRequest) {
				c.manifest.MainFile, c.affinity, c.manifest.Preview = "paper/main.tex", "paper-"+engine, true
			})
			live := compiled(t, request)
			if !strings.Contains(live.timing, `"engine":"`+engine+`"`) {
				t.Fatalf("timing names another engine: %s", live.timing)
			}
			if !strings.Contains(string(live.parsed.artifact(t, "main.bbl")), "Literate Programming") {
				t.Fatal("biber did not resolve the citation")
			}
			synctex, err := gzip.NewReader(bytes.NewReader(live.parsed.artifact(t, "main.synctex.gz")))
			if err != nil {
				t.Fatal(err)
			}
			index, _ := io.ReadAll(synctex)
			// The web's SyncTeX reader strips everything up to source/ and any ".".
			if !regexp.MustCompile(`\/texfolia-run\/source\/paper\/(\.\/)?chapters\/one\.tex`).Match(index) {
				t.Fatalf("SyncTeX lost the project path: %s", index[:min(len(index), 1500)])
			}
			image, err := png.Decode(bytes.NewReader(live.parsed.entries["preview.png"]))
			if err != nil || image.Bounds().Dy() != 1200 {
				t.Fatalf("preview: %v", err)
			}
			warm := compiled(t, request.with(func(c *compileRequest) { c.manifest.Incremental, c.blobs, c.manifest.Preview = true, nil, false }))
			if !strings.Contains(warm.timing, `"archiveStatus":"warm"`) {
				t.Fatalf("an incremental compile was cold: %s", warm.timing)
			}
		})
	}
}

func TestIntegrationBibTeXAndUnicodeFonts(t *testing.T) {
	natbib := `\documentclass{article}\usepackage{natbib}\begin{document}\citet{knuth}\bibliographystyle{plainnat}\bibliography{refs}\end{document}`
	live := compiled(t, sources(map[string]string{"main.tex": natbib, "refs.bib": bibliography}).with(func(c *compileRequest) { c.affinity = "natbib" }))
	if !strings.Contains(string(live.parsed.artifact(t, "main.bbl")), "Knuth") {
		t.Fatal("BibTeX did not run")
	}
	unicode := `\documentclass{article}\usepackage{fontspec}\setmainfont{TeX Gyre Pagella}\begin{document}Grüße, Ελληνικά, naïve café.\end{document}`
	for _, engine := range []string{"xelatex", "lualatex"} {
		compiled(t, source(unicode).with(withEngine(engine)).with(func(c *compileRequest) { c.affinity = "fonts-" + engine }))
	}
}

func TestIntegrationDocumentsCannotRunCommands(t *testing.T) {
	marker := "/tmp/texfolia-escape"
	documents := map[string]compileRequest{
		"write18": source(`\documentclass{article}\begin{document}\immediate\write18{touch ` + marker + `}x\end{document}`),
		"latexmkrc": sources(map[string]string{
			"main.tex":   `\documentclass{article}\begin{document}x\end{document}`,
			"latexmkrc":  `system("touch ` + marker + `"); $pdflatex = "touch ` + marker + `; pdflatex %O %S";`,
			".latexmkrc": `system("touch ` + marker + `");`,
		}),
		"lua": source(`\documentclass{article}\begin{document}\directlua{os.execute("touch ` + marker + `") io.popen("touch ` + marker + `")}x\end{document}`).with(withEngine("lualatex")),
	}
	for name, request := range documents {
		t.Run(name, func(t *testing.T) {
			live := compileLive(t, request.with(func(c *compileRequest) { c.affinity = "escape-" + name }))
			if live.status != 200 && live.status != 422 {
				t.Fatalf("unexpected status %d", live.status)
			}
		})
	}
	// The marker would be in the container, so ask a document to look for it.
	probe := source(`\documentclass{article}\begin{document}\IfFileExists{` + marker + `}{ESCAPED}{CONTAINED}\end{document}`).with(func(c *compileRequest) { c.affinity = "escape-probe" })
	live := compileLive(t, probe)
	if live.status == 200 && strings.Contains(string(live.parsed.entries["output.pdf"]), "ESCAPED") {
		t.Fatal("a document ran a command")
	}
}

func TestIntegrationDocumentsCannotReadOtherProjects(t *testing.T) {
	secret := "SECRET-" + hashSource(time.Now().String())[:12]
	owner := sources(map[string]string{"main.tex": `\documentclass{article}\begin{document}\input{secret}\end{document}`, "secret.tex": secret}).with(func(c *compileRequest) { c.affinity = "owner" })
	compiled(t, owner)
	// Every way in: TeX's own reads, absolute paths, and Lua walking the disk.
	thief := source(`\documentclass{article}
\begin{document}
\IfFileExists{/var/lib/texfolia-compiler/slot-0/texfolia-run/source/secret.tex}{\input{/var/lib/texfolia-compiler/slot-0/texfolia-run/source/secret.tex}}{}
\directlua{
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
  pcall(walk, "/var/lib/texfolia-compiler", 0)
  pcall(walk, "/tmp", 0)
  texio.write_nl("LEAKED:" .. table.concat(found, ","))
}
x
\end{document}`).with(withEngine("lualatex")).with(func(c *compileRequest) { c.affinity = "thief" })
	live := compileLive(t, thief)
	if bytes.Contains(live.body, []byte(secret)) {
		t.Fatal("one project read another's source")
	}
	if live.status == 200 && !strings.Contains(live.parsed.result.Log, "LEAKED:") {
		t.Fatalf("the probe did not run, so it proves nothing: %s", live.parsed.result.Log)
	}
}

func TestIntegrationEndlessDocumentsTimeOut(t *testing.T) {
	started := time.Now()
	live := compileLive(t, source(`\documentclass{article}\begin{document}\def\x{\x}\x\end{document}`).with(func(c *compileRequest) {
		c.timeoutMs, c.affinity = 3000, "endless"
	}))
	if live.status != 408 || time.Since(started) > 30*time.Second {
		t.Fatalf("an endless document ran for %v and answered %d", time.Since(started), live.status)
	}
	compiled(t, source(`\documentclass{article}\begin{document}after\end{document}`).with(func(c *compileRequest) { c.affinity = "endless" }))
}

func TestIntegrationBoundaryPathsCompile(t *testing.T) {
	document := `\documentclass{article}\begin{document}Source path boundary check\end{document}`
	files := map[string]string{"main.tex": document}
	for _, path := range []string{strings.Repeat("a", 240), strings.Repeat("é", 120), strings.Repeat("🦉", 60), "sections/日本語.tex", "chapters/out/notes.tex", "folder/" + strings.Repeat("b", 233)} {
		files[path] = "unreferenced source"
	}
	compiled(t, sources(files).with(func(c *compileRequest) { c.affinity = "paths" }))
	for _, main := range []string{strings.Repeat("a", 236) + ".tex", strings.Repeat("é", 118) + ".tex"} {
		live := compiled(t, sources(map[string]string{main: document}).with(func(c *compileRequest) { c.manifest.MainFile, c.affinity = main, "paths" }))
		live.parsed.artifact(t, strings.TrimSuffix(main, ".tex")+".synctex.gz")
	}
}
