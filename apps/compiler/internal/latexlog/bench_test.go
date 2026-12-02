package latexlog

import (
	"encoding/json"
	"runtime/debug"
	"slices"
	"testing"
	"time"
)

// largeCase is the whole log of a generated document, with the project's
// paths, as the compiler parses it.
func largeCase(t testing.TB, document, engine string) (string, Options) {
	t.Helper()
	var golden goldenFile
	if err := json.Unmarshal(readData(t, "golden/"+document+".json.gz"), &golden); err != nil {
		t.Fatal(err)
	}
	for _, c := range golden.Cases {
		if c.Name == engine+".full +hints" {
			return caseLog(t, c), Options{Resolve: NewResolver(golden.Paths, golden.MainFile), MainFile: golden.MainFile, Hints: true}
		}
	}
	t.Fatalf("no %s case for %s", engine, document)
	return "", Options{}
}

func BenchmarkParse(b *testing.B) {
	for _, document := range []string{"thesis-errors", "thesis-biber", "thesis-bibtex", "bad-boxes"} {
		log, options := largeCase(b, document, "pdflatex")
		b.Run(document, func(b *testing.B) {
			b.SetBytes(int64(len(log)))
			b.ReportAllocs()
			for b.Loop() {
				AppendJSON(nil, Parse(log, options))
			}
		})
	}
}

// A realistic log is parsed in under 10 ms, its diagnostics encoded. The error
// thesis has 3,800 diagnostics where a real document has dozens, and is the
// slowest of them.
func TestParsesARealisticLogQuickly(t *testing.T) {
	if info, _ := debug.ReadBuildInfo(); testing.Short() || slices.Contains(info.Settings, debug.BuildSetting{Key: "-race", Value: "true"}) {
		t.Skip("timing needs an optimized build")
	}
	for document, limit := range map[string]time.Duration{
		"thesis-biber":  10 * time.Millisecond,
		"thesis-bibtex": 10 * time.Millisecond,
		"thesis-errors": 20 * time.Millisecond,
	} {
		log, options := largeCase(t, document, "pdflatex")
		times := make([]time.Duration, 25)
		for i := range times {
			started := time.Now()
			AppendJSON(nil, Parse(log, options))
			times[i] = time.Since(started)
		}
		slices.Sort(times)
		t.Logf("%s: %d KiB in %v (median)", document, len(log)/1024, times[len(times)/2])
		if times[len(times)/2] > limit {
			t.Errorf("%s took %v, over %v", document, times[len(times)/2], limit)
		}
	}
}
