// Command bench runs the Go port of the log parser for bench/run.ts.
//
//	bench parse <log> <options.json>         prints the diagnostics as JSON
//	bench time <log> <options.json> <runs>   prints parse and encode times
//	bench memory <log> <options.json>        prints memory used by one parse
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/texfolia/texfolia/packages/latex-log/bench/go/latexlog"
)

type options struct {
	Paths    []string `json:"paths"`
	MainFile string   `json:"mainFile"`
	Hints    bool     `json:"hints"`
}

func load(logPath, optionsPath string) (string, latexlog.Options) {
	raw, err := os.ReadFile(logPath)
	check(err)
	var o options
	encoded, err := os.ReadFile(optionsPath)
	check(err)
	check(json.Unmarshal(encoded, &o))
	return string(raw), latexlog.Options{
		ResolvePath: latexlog.ProjectFileResolver(o.Paths, o.MainFile),
		MainFile:    o.MainFile,
		Hints:       o.Hints,
	}
}

func check(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

// peakRSS is the process's peak resident set size (VmHWM).
func peakRSS() int64 {
	status, err := os.ReadFile("/proc/self/status")
	check(err)
	for _, line := range strings.Split(string(status), "\n") {
		if rest, ok := strings.CutPrefix(line, "VmHWM:"); ok {
			kb, err := strconv.ParseInt(strings.TrimSuffix(strings.TrimSpace(rest), " kB"), 10, 64)
			check(err)
			return kb * 1024
		}
	}
	check(fmt.Errorf("no VmHWM"))
	return 0
}

// resetPeakRSS sets VmHWM to the current RSS. Linux keeps it across exec, so
// it would otherwise start at the parent's peak.
func resetPeakRSS() { check(os.WriteFile("/proc/self/clear_refs", []byte("5"), 0)) }

func main() {
	switch os.Args[1] {
	case "parse":
		log, o := load(os.Args[2], os.Args[3])
		encoded, err := latexlog.ParseJSON(log, o)
		check(err)
		os.Stdout.Write(encoded)
	case "time":
		log, o := load(os.Args[2], os.Args[3])
		runs, err := strconv.Atoi(os.Args[4])
		check(err)
		parse := make([]float64, 0, runs)
		encode := make([]float64, 0, runs)
		bytes := 0
		for i := 0; i < runs; i++ {
			start := time.Now()
			diagnostics := latexlog.Parse(log, o)
			parsed := time.Now()
			encoded, err := json.Marshal(diagnostics)
			check(err)
			parse = append(parse, float64(parsed.Sub(start).Nanoseconds())/1e6)
			encode = append(encode, float64(time.Since(parsed).Nanoseconds())/1e6)
			bytes = len(encoded)
		}
		check(json.NewEncoder(os.Stdout).Encode(map[string]any{"parseMs": parse, "encodeMs": encode, "jsonBytes": bytes}))
	case "memory":
		log, o := load(os.Args[2], os.Args[3])
		runtime.GC()
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		resetPeakRSS()
		rss := peakRSS()
		encoded, err := latexlog.ParseJSON(log, o)
		check(err)
		peak := peakRSS()
		runtime.ReadMemStats(&after)
		check(json.NewEncoder(os.Stdout).Encode(map[string]any{
			"peakRssGrowthBytes": peak - rss,
			"allocatedBytes":     after.TotalAlloc - before.TotalAlloc,
			"jsonBytes":          len(encoded),
		}))
	default:
		check(fmt.Errorf("unknown command %q", os.Args[1]))
	}
}
