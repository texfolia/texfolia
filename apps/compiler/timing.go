package main

import "time"

type engineTiming struct {
	Engine           string   `json:"engine"`
	Temperature      string   `json:"temperature"`
	EngineStartedAt  int64    `json:"engineStartedAt,omitempty"`
	InputPrepMs      *float64 `json:"inputPrepMs"`
	CompileMs        *float64 `json:"compileMs"`
	OutputMs         *float64 `json:"outputMs"`
	CacheUsed        bool     `json:"cacheUsed"`
	PassMode         string   `json:"passMode,omitempty"`
	NeedsConvergence bool     `json:"needsConvergence,omitempty"`
	ContainerBootID  string   `json:"containerBootId,omitempty"`
	BootMs           *float64 `json:"bootMs,omitempty"`
	ImageSizeBytes   *int64   `json:"imageSizeBytes,omitempty"`
	ArchiveStatus    string   `json:"archiveStatus,omitempty"`
	ArchiveFetchMs   *float64 `json:"archiveFetchMs,omitempty"`
	ArchiveUnpackMs  *float64 `json:"archiveUnpackMs,omitempty"`
	ArchiveBytes     int64    `json:"archiveBytes,omitempty"`
	LogParseMs       *float64 `json:"logParseMs,omitempty"`
	PreambleCacheHit *bool    `json:"preambleCacheHit,omitempty"`
	PreambleBuildMs  *float64 `json:"preambleBuildMs,omitempty"`
	// hit, built, deferred (dumped after a fast pass), failed (skipped), or busy.
	PreambleStatus string `json:"preambleStatus,omitempty"`
}

func elapsedMs(start time.Time) *float64 { return ms(time.Since(start)) }

func ms(d time.Duration) *float64 {
	value := float64(d) / float64(time.Millisecond)
	return &value
}
