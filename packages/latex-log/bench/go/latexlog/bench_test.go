package latexlog

import (
	"compress/gzip"
	"io"
	"os"
	"testing"
)

// BenchmarkLarge parses the largest generated transcript.
//
//	GOWORK=off go test -bench . -benchmem ./latexlog
func BenchmarkLarge(b *testing.B) {
	for _, name := range []string{"bad-boxes", "thesis-errors"} {
		file, err := os.Open("../../transcripts/" + name + "/pdflatex.log.gz")
		if err != nil {
			b.Skip(err)
		}
		reader, err := gzip.NewReader(file)
		if err != nil {
			b.Fatal(err)
		}
		raw, err := io.ReadAll(reader)
		if err != nil {
			b.Fatal(err)
		}
		log := string(raw)
		options := Options{ResolvePath: ProjectFileResolver([]string{"main.tex"}, "main.tex"), MainFile: "main.tex"}
		b.Run(name, func(b *testing.B) {
			b.SetBytes(int64(len(log)))
			for b.Loop() {
				Parse(log, options)
			}
		})
	}
}
