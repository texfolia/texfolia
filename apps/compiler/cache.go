package main

import (
	"archive/tar"
	"bytes"
	"errors"
	"io"
	"maps"
	"sort"
	"strings"

	"github.com/klauspost/compress/zstd"
)

const maxCacheArchiveBytes = maxArtifactBytes + 1024*1024
const maxCacheFiles = 1024

// The first entry of every cache archive names the engine that wrote it.
const cacheEngineEntry = ".texfolia-engine"

// Internal cache metadata entries stored alongside TeX's auxiliary files.
// prepare() never writes these into TeX's out/ directory.
const (
	cacheBibDigestEntry   = ".texfolia-bib-digest"
	cacheUnconvergedEntry = ".texfolia-unconverged"
)

func isCacheMeta(path string) bool {
	return path == cacheBibDigestEntry || path == cacheUnconvergedEntry
}

// hasAuxCache reports whether the cache has at least one TeX auxiliary file
// from a previous build (as opposed to being empty or metadata-only).
func hasAuxCache(cache map[string][]byte) bool {
	for name := range cache {
		if !isCacheMeta(name) {
			return true
		}
	}
	return false
}

func unpackCache(input io.Reader, engine string) (map[string][]byte, error) {
	decoder, err := zstd.NewReader(input, zstd.WithDecoderConcurrency(1), zstd.WithDecoderMaxMemory(64*1024*1024))
	if err != nil {
		return nil, err
	}
	defer decoder.Close()
	decoded := &io.LimitedReader{R: decoder, N: maxArtifactBytes + maxCacheFiles*4096 + 1024 + 1}
	reader := tar.NewReader(decoded)
	if header, err := reader.Next(); err != nil || header.Name != cacheEngineEntry || header.Size > 64 {
		return nil, errors.New("cache archive names no engine")
	}
	if written, err := io.ReadAll(reader); err != nil || string(written) != engine {
		return nil, errors.New("cache archive is from another engine")
	}
	files := make(map[string][]byte)
	var size int64
	for {
		header, err := reader.Next()
		if errors.Is(err, io.EOF) {
			if _, err := io.Copy(io.Discard, decoded); err != nil {
				return nil, err
			}
			if decoded.N == 0 {
				return nil, errors.New("expanded cache archive exceeds limit")
			}
			return files, nil
		}
		if err != nil {
			return nil, err
		}
		size += header.Size
		if header.Typeflag != tar.TypeReg || !validPath(header.Name) || header.Size < 0 || size > maxArtifactBytes || len(files) >= maxCacheFiles {
			return nil, errors.New("invalid cache archive entry")
		}
		// A cache never restores what TeX only writes.
		if !cacheable(header.Name) {
			continue
		}
		if _, exists := files[header.Name]; exists {
			return nil, errors.New("duplicate cache archive entry")
		}
		for path := range files {
			if strings.HasPrefix(path, header.Name+"/") || strings.HasPrefix(header.Name, path+"/") {
				return nil, errors.New("conflicting cache archive entries")
			}
		}
		content, err := io.ReadAll(reader)
		if err != nil {
			return nil, err
		}
		files[header.Name] = content
	}
}

func packCache(files map[string][]byte, engine string) ([]byte, error) {
	if len(files) > maxCacheFiles {
		return nil, errors.New("too many cache archive entries")
	}
	var output bytes.Buffer
	encoder, err := zstd.NewWriter(&output, zstd.WithEncoderConcurrency(1), zstd.WithEncoderLevel(zstd.SpeedFastest))
	if err != nil {
		return nil, err
	}
	archive := tar.NewWriter(encoder)
	paths := make([]string, 0, len(files))
	for path := range files {
		paths = append(paths, path)
	}
	sort.Strings(paths)
	files = maps.Clone(files)
	files[cacheEngineEntry] = []byte(engine)
	paths = append([]string{cacheEngineEntry}, paths...)
	for _, path := range paths {
		content := files[path]
		if err = archive.WriteHeader(&tar.Header{Name: path, Mode: 0600, Size: int64(len(content)), Typeflag: tar.TypeReg}); err != nil {
			break
		}
		if _, err = archive.Write(content); err != nil {
			break
		}
	}
	archiveErr := archive.Close()
	encodeErr := encoder.Close()
	if err != nil {
		return nil, err
	}
	if archiveErr != nil {
		return nil, archiveErr
	}
	if encodeErr != nil {
		return nil, encodeErr
	}
	if output.Len() > maxCacheArchiveBytes {
		return nil, errors.New("cache archive exceeds limit")
	}
	return output.Bytes(), nil
}

// TeX reads auxiliary files back. It only ever writes these, and a build that
// fails early must not find a previous build's log.
func cacheable(path string) bool {
	for _, suffix := range []string{".log", ".synctex.gz", ".synctex", ".pdf"} {
		if strings.HasSuffix(path, suffix) {
			return false
		}
	}
	return true
}

// resultCache is what the next compile starts from.
func resultCache(result *result) (map[string][]byte, error) {
	files := make(map[string][]byte)
	for _, path := range result.artifacts {
		if !cacheable(path) {
			continue
		}
		content, err := result.source.ReadFile("out/" + path)
		if err != nil {
			return nil, err
		}
		files[path] = content
	}
	if result.passMode == "fast" && result.needsConvergence {
		if result.prevBibDigest != "" {
			files[cacheBibDigestEntry] = []byte(result.prevBibDigest)
		}
		files[cacheUnconvergedEntry] = []byte("1")
	} else if result.bibDigest != "" {
		files[cacheBibDigestEntry] = []byte(result.bibDigest)
	}
	return files, nil
}
