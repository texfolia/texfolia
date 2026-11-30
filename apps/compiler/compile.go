package main

import (
	"context"
	"errors"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strings"
	"time"
)

const (
	maxLogBytes = 64 * 1024
	maxPDFBytes = 20 * 1024 * 1024
)

// The engines a project may choose, by their wire names, and the latexmk mode
// that runs each.
var engines = map[string]string{
	"pdflatex": "-pdf",
	"xelatex":  "-pdfxe",
	"lualatex": "-pdflua",
}

type limitedLog struct{ data []byte }

func (l *limitedLog) Write(p []byte) (int, error) {
	n := len(p)
	l.data = append(l.data, p[:min(len(p), maxLogBytes-len(l.data))]...)
	return n, nil
}

// result is a finished compile. Every read goes through source, which TeX can
// no longer change and cannot point outside of.
type result struct {
	pdf       *os.File
	pdfName   string
	engine    string
	log       string
	source    *os.Root
	artifacts []string
}

func (r *result) close() {
	_ = r.pdf.Close()
	_ = r.source.Close()
}

func transcript(root *os.Root, name string) (string, error) {
	file, err := openRegular(root, name)
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	defer file.Close()
	stat, err := file.Stat()
	if err != nil {
		return "", err
	}
	if stat.Size() <= maxLogBytes {
		data, err := io.ReadAll(io.LimitReader(file, maxLogBytes))
		return string(data), err
	}
	head, err := io.ReadAll(io.LimitReader(file, maxLogBytes/2))
	if err != nil {
		return "", err
	}
	if _, err := file.Seek(-maxLogBytes/2, io.SeekEnd); err != nil {
		return "", err
	}
	tail, err := io.ReadAll(io.LimitReader(file, maxLogBytes/2))
	return string(head) + "\n…\n" + string(tail), err
}

// openRegular opens a file TeX wrote, refusing anything but a regular file.
func openRegular(root *os.Root, name string) (*os.File, error) {
	info, err := root.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("TeX produced a non-regular output file")
	}
	return root.Open(name)
}

// prepare lays out the project for TeX: sources linked from the slot's blobs,
// the cache restored into the output directory, and empty scratch space.
func (s *slot) prepare(p project) error {
	if err := os.RemoveAll(s.runDir()); err != nil {
		return err
	}
	if err := serviceDir(s.runDir(), s.box != nil); err != nil {
		return err
	}
	for _, dir := range []string{s.source(), filepath.Join(s.source(), "out"), filepath.Join(s.runDir(), "tmp")} {
		if err := s.box.mkdir(dir); err != nil {
			return err
		}
	}
	for name, content := range p.cache {
		target := filepath.Join(s.source(), "out", name)
		if err := os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return err
		}
		if err := os.WriteFile(target, content, 0600); err != nil {
			return err
		}
	}
	for name, blob := range p.files {
		target := filepath.Join(s.source(), name)
		if err := os.MkdirAll(filepath.Dir(target), 0700); err != nil {
			return err
		}
		if err := os.Link(blob, target); err != nil {
			return err
		}
	}
	// The links stay the service's: the walk changes only what it created.
	return filepath.WalkDir(s.source(), func(name string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		relative, err := filepath.Rel(s.source(), name)
		if err != nil {
			return err
		}
		if _, linked := p.files[filepath.ToSlash(relative)]; linked {
			return nil
		}
		return s.box.own(name)
	})
}

func (s *slot) compile(ctx context.Context, p project, timeout time.Duration, timing *engineTiming) (_ *result, err error) {
	prepStart := time.Now()
	defer func() {
		if timing.InputPrepMs == nil {
			timing.InputPrepMs = elapsedMs(prepStart)
		}
	}()
	if err = s.prepare(p); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	output := filepath.Join(s.source(), "out")
	// latexmk runs where the main file is, as TeX resolves inputs from there.
	cmd := limitedCommand(ctx, s.box, "latexmk", "-norc", engines[p.engine], "-silent", "-interaction=nonstopmode", "-file-line-error",
		"-synctex=1", "-no-shell-escape", "-outdir="+output, "./"+path.Base(p.mainFile))
	cmd.Dir = filepath.Join(s.source(), filepath.FromSlash(path.Dir(p.mainFile)))
	cmd.Env = texEnvironment(s.home(), filepath.Join(s.runDir(), "tmp"))
	stdout, stderr := &limitedLog{}, &limitedLog{}
	cmd.Stdout, cmd.Stderr = stdout, stderr
	timing.InputPrepMs = elapsedMs(prepStart)
	compileStart := time.Now()
	runErr := runLimited(cmd, s.box)
	timing.CompileMs = elapsedMs(compileStart)
	outputStart := time.Now()
	defer func() { timing.OutputMs = elapsedMs(outputStart) }()
	source, err := os.OpenRoot(s.source())
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			_ = source.Close()
		}
	}()
	name := strings.TrimSuffix(path.Base(p.mainFile), ".tex")
	logName := "out/" + name + ".log"
	texLog, err := transcript(source, logName)
	if err != nil {
		return nil, err
	}
	var logs []string
	for _, log := range []string{string(stdout.data), string(stderr.data), texLog} {
		if log = strings.TrimSpace(log); log != "" {
			logs = append(logs, log)
		}
	}
	log := strings.ToValidUTF8(strings.Join(logs, "\n"), "�")
	failureLog := func() *logArtifact {
		file, readErr := openRegular(source, logName)
		if readErr != nil {
			return nil
		}
		defer file.Close()
		raw, readErr := io.ReadAll(io.LimitReader(file, maxArtifactBytes+1))
		if readErr != nil || len(raw) > maxArtifactBytes {
			return nil
		}
		return &logArtifact{path: name + ".log", content: raw}
	}
	if ctx.Err() != nil {
		return nil, &httpError{status: 408, message: "Compilation timed out", log: log, logFile: failureLog()}
	}
	if runErr != nil {
		var exit *exec.ExitError
		if errors.As(runErr, &exit) && exit.ExitCode() != limiterFailed {
			return nil, &httpError{status: 422, message: "LaTeX compilation failed", log: log, logFile: failureLog()}
		}
		return nil, runErr
	}
	pdf, err := openRegular(source, "out/"+name+".pdf")
	if err != nil {
		return nil, err
	}
	stat, err := pdf.Stat()
	if err != nil || stat.Size() > maxPDFBytes {
		_ = pdf.Close()
		if err != nil {
			return nil, err
		}
		return nil, &httpError{status: 413, message: "PDF exceeds 20 MiB"}
	}
	artifacts := []string{}
	var artifactBytes int64
	err = fs.WalkDir(source.FS(), "out", func(name string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		if !entry.Type().IsRegular() {
			return errors.New("TeX produced a non-regular output file")
		}
		relative := strings.TrimPrefix(name, "out/")
		if !validPath(relative) {
			return errors.New("TeX produced an invalid output path")
		}
		// XeLaTeX's intermediate output is of no use to anyone.
		if strings.HasSuffix(relative, ".xdv") {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		artifactBytes += info.Size()
		if artifactBytes > maxArtifactBytes {
			return &httpError{status: 413, message: "Build output exceeds 32 MiB"}
		}
		artifacts = append(artifacts, relative)
		return nil
	})
	if err != nil {
		_ = pdf.Close()
		return nil, err
	}
	return &result{pdf: pdf, pdfName: name + ".pdf", engine: p.engine, log: log, source: source, artifacts: artifacts}, nil
}

// texEnvironment is all TeX sees of the service's environment. kpathsea reads
// these over texmf.cnf, so documents cannot run commands or write outside the
// project, and per-user caches stay in the slot.
func texEnvironment(home, temporary string) []string {
	env := []string{
		"HOME=" + home,
		"TMPDIR=" + temporary,
		"TEXMFHOME=" + filepath.Join(home, "texmf"),
		"TEXMFVAR=" + filepath.Join(home, "texmf-var"),
		"TEXMFCONFIG=" + filepath.Join(home, "texmf-config"),
		"shell_escape=f",
		"openout_any=p",
		// Reads stay at TeX Live's default: luaotfload opens absolute paths, and
		// the slot's account already keeps other projects out of reach.
		"openin_any=a",
		// Unwrapped logs keep paths and messages on one line for the log parser.
		"max_print_line=10000",
	}
	for _, key := range []string{"PATH", "LANG"} {
		if value, ok := os.LookupEnv(key); ok {
			env = append(env, key+"="+value)
		}
	}
	return env
}
