package main

import (
	"fmt"
	"strings"
)

const maxProjectBytes = 10 * 1024 * 1024
const maxArtifactBytes = 32 * 1024 * 1024

// The app refuses to add files past this, and to compile a project over it,
// with the same limit and message (maxProjectFiles in
// @texfolia/contracts; TestSharedFileLimit compares them).
const maxSourceFiles = 1000
const tooManyFiles = "Projects can have at most 1,000 files."

// A project is a set of source paths, each hard-linked from a file on disk.
type project struct {
	engine    string
	mainFile  string
	files     map[string]string
	cache     map[string][]byte
	clean     bool
	inline    bool
	fast      bool
	bibDigest string
	// SOURCE_DATE_EPOCH for TeX, when the request set one.
	sourceDateEpoch int64
	// The preamble the build found, and the container's formats. Either may be nil.
	preamble *preambleInfo
	// Waits for the preamble the sources were searched for, when set.
	awaitPreamble func() *preambleInfo
	fmt           *fmtStore
}

func validPath(path string) bool {
	if path == "" || len(path) > 255 || strings.ContainsAny(path, "\\:") {
		return false
	}
	for _, char := range path {
		if char < 32 {
			return false
		}
	}
	for _, part := range strings.Split(path, "/") {
		if part == "" || part == "." || part == ".." {
			return false
		}
	}
	return true
}

func sourcePath(path string) bool {
	return len(path) <= 240 && validPath(path) && !strings.EqualFold(strings.Split(path, "/")[0], "out")
}

type httpError struct {
	status  int
	message string
	code    string
	buildLog
	logFile  *logArtifact
	rawLog   []string
	exitCode *int
	// The failure's saved log, which the result lists.
	files []artifactFile
}

func (e *httpError) Error() string { return fmt.Sprintf("%d: %s", e.status, e.message) }

type logArtifact struct {
	path    string
	content []byte
}
