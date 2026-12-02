package latexlog

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// The golden files in testdata/latexlog/golden hold the diagnostics the
// parser must give for every transcript in testdata/latexlog: the real TeX
// Live logs of hand-made documents (fixtures/) and of generated theses and a
// bad-boxes document (large/). They began as the output of the TypeScript
// parser this one replaced, so they change only on purpose: see
// testdata/latexlog/README.md.

var update = flag.Bool("update", false, "rewrite the golden files with the parser's diagnostics")

const testdata = "../../testdata/latexlog"

type goldenFile struct {
	MainFile string       `json:"mainFile"`
	Paths    []string     `json:"paths"`
	Cases    []goldenCase `json:"cases"`
}

type goldenCase struct {
	Name string `json:"name"`
	// The files the log is made of, joined as the compiler joins its parts.
	Files       []string        `json:"files"`
	Hints       bool            `json:"hints"`
	Diagnostics json.RawMessage `json:"diagnostics"`
}

func readData(t testing.TB, name string) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(testdata, name))
	if err != nil {
		t.Fatal(err)
	}
	if strings.HasSuffix(name, ".gz") {
		reader, err := gzip.NewReader(bytes.NewReader(data))
		if err != nil {
			t.Fatal(err)
		}
		if data, err = io.ReadAll(reader); err != nil {
			t.Fatal(err)
		}
	}
	return data
}

// joinParts joins parts of a log as the compiler does: each trimmed, the
// empty ones dropped.
func joinParts(parts []string) string {
	var kept []string
	for _, part := range parts {
		if part = strings.TrimSpace(part); part != "" {
			kept = append(kept, part)
		}
	}
	return strings.Join(kept, "\n")
}

func caseLog(t testing.TB, c goldenCase) string {
	parts := make([]string, len(c.Files))
	for i, name := range c.Files {
		parts[i] = string(readData(t, name))
	}
	return strings.ToValidUTF8(joinParts(parts), "�")
}

func decode(t testing.TB, data []byte) []any {
	t.Helper()
	var value []any
	if err := json.Unmarshal(data, &value); err != nil {
		t.Fatalf("invalid JSON: %v\n%.200s", err, data)
	}
	if value == nil {
		value = []any{}
	}
	return value
}

func firstDifference(expected, actual []any) string {
	for i := 0; i < max(len(expected), len(actual)); i++ {
		var want, got any
		if i < len(expected) {
			want = expected[i]
		}
		if i < len(actual) {
			got = actual[i]
		}
		if !reflect.DeepEqual(want, got) {
			wanted, _ := json.MarshalIndent(want, "", " ")
			gotten, _ := json.MarshalIndent(got, "", " ")
			return fmt.Sprintf("diagnostic %d of %d expected, %d got:\nwant %s\n got %s",
				i, len(expected), len(actual), wanted, gotten)
		}
	}
	return ""
}

// write saves a golden file as the generator that made them does: indented by
// one space, and gzipped when the name says so.
func write(t *testing.T, name string, golden goldenFile) {
	t.Helper()
	var encoded bytes.Buffer
	encoder := json.NewEncoder(&encoded)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(golden); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if strings.HasSuffix(name, ".gz") {
		writer, _ := gzip.NewWriterLevel(&out, gzip.BestCompression)
		_, _ = writer.Write(bytes.TrimSpace(encoded.Bytes()))
		if err := writer.Close(); err != nil {
			t.Fatal(err)
		}
	} else if err := json.Indent(&out, bytes.TrimSpace(encoded.Bytes()), "", " "); err != nil {
		t.Fatal(err)
	} else {
		out.WriteByte('\n')
	}
	if err := os.WriteFile(filepath.Join(testdata, name), out.Bytes(), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestGolden(t *testing.T) {
	names, err := filepath.Glob(filepath.Join(testdata, "golden", "*.json*"))
	if err != nil || len(names) == 0 {
		t.Fatalf("no golden files: %v", err)
	}
	for _, name := range names {
		relative, _ := filepath.Rel(testdata, name)
		t.Run(strings.TrimSuffix(strings.TrimSuffix(filepath.Base(name), ".gz"), ".json"), func(t *testing.T) {
			var golden goldenFile
			if err := json.Unmarshal(readData(t, relative), &golden); err != nil {
				t.Fatal(err)
			}
			resolve := NewResolver(golden.Paths, golden.MainFile)
			changed := false
			for i, c := range golden.Cases {
				t.Run(c.Name, func(t *testing.T) {
					got := Parse(caseLog(t, c), Options{Resolve: resolve, MainFile: golden.MainFile, Hints: c.Hints})
					encoded := AppendJSON(nil, got)
					actual := decode(t, encoded)
					diff := firstDifference(decode(t, c.Diagnostics), actual)
					switch {
					case diff == "":
					case *update:
						golden.Cases[i].Diagnostics = encoded
						changed = true
					default:
						t.Error(diff)
					}
				})
			}
			if changed {
				write(t, relative, golden)
			}
		})
	}
}
