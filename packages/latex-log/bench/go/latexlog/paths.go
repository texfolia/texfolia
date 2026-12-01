package latexlog

import (
	"regexp"
	"strings"
)

var (
	normalizeQuotes   = regexp.MustCompile(`^"|"$`)
	normalizeSlashes  = regexp.MustCompile(`/{2,}`)
	normalizeDotSlash = regexp.MustCompile(`(^|/)(?:\./)+`)
	fileExtension     = regexp.MustCompile(`\.[^/.]+$`)
	drivePath         = regexp.MustCompile(`^[A-Za-z]:/`)
)

func normalizePath(path string) string {
	path = normalizeQuotes.ReplaceAllString(path, "")
	path = strings.ReplaceAll(path, `\`, "/")
	path = normalizeSlashes.ReplaceAllString(path, "/")
	return normalizeDotSlash.ReplaceAllString(path, "$1")
}

// collapse resolves ".." segments; false when they climb above the start.
func collapse(path string) (string, bool) {
	var parts []string
	for _, part := range strings.Split(path, "/") {
		switch part {
		case "..":
			if len(parts) == 0 {
				return "", false
			}
			parts = parts[:len(parts)-1]
		case ".":
		default:
			parts = append(parts, part)
		}
	}
	return strings.Join(parts, "/"), true
}

// ProjectFileResolver is projectFileResolver from @texfolia/latex-log.
func ProjectFileResolver(paths []string, mainFile string) func(string) (string, bool) {
	known := make(map[string]bool, len(paths))
	stems := make(map[string]string, len(paths))
	ambiguous := map[string]bool{}
	for _, path := range paths {
		known[path] = true
		stem := fileExtension.ReplaceAllString(path, "")
		if _, seen := stems[stem]; seen {
			ambiguous[stem] = true
		}
		stems[stem] = path
	}
	lookup := func(path string) (string, bool) {
		if known[path] {
			return path, true
		}
		if stem, ok := stems[path]; ok && !ambiguous[path] {
			return stem, true
		}
		return "", false
	}
	main := ""
	if mainFile != "" {
		main = normalizePath(mainFile)
	}
	base := ""
	if slash := strings.LastIndexByte(main, '/'); slash >= 0 {
		base = main[:slash]
	}
	return func(raw string) (string, bool) {
		path := normalizePath(jsTrim(raw))
		if path == "" {
			return "", false
		}
		if !strings.HasPrefix(path, "/") && !drivePath.MatchString(path) {
			joined := path
			if base != "" {
				joined = base + "/" + path
			}
			if relative, ok := collapse(joined); ok {
				if match, ok := lookup(relative); ok {
					return match, true
				}
			}
		}
		// Absolute paths end with the project path, after the build folder.
		for offset := strings.IndexByte(path, '/'); offset != -1; {
			if match, ok := lookup(path[offset+1:]); ok {
				return match, true
			}
			next := strings.IndexByte(path[offset+1:], '/')
			if next == -1 {
				break
			}
			offset += next + 1
		}
		return "", false
	}
}
