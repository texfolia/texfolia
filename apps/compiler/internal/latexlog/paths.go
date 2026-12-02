package latexlog

import "strings"

// normalize removes quotes, "./" segments and doubled slashes.
func normalize(path string) string {
	path = strings.TrimPrefix(path, `"`)
	path = strings.TrimSuffix(path, `"`)
	if strings.IndexByte(path, '\\') >= 0 {
		path = strings.ReplaceAll(path, `\`, "/")
	}
	if !strings.Contains(path, "//") && !strings.Contains(path, "./") {
		return path
	}
	parts := strings.Split(path, "/")
	kept := parts[:0]
	for i, part := range parts {
		// A "." followed by a slash is a segment of its own to drop. Empty
		// parts are doubled slashes, except at the ends.
		if (part == "." && i < len(parts)-1) || (part == "" && i > 0 && i < len(parts)-1) {
			continue
		}
		kept = append(kept, part)
	}
	return strings.Join(kept, "/")
}

// withoutExtension removes the last "." and what follows it, unless a slash
// does.
func withoutExtension(path string) string {
	dot := strings.LastIndexByte(path, '.')
	if dot < 0 || dot+1 >= len(path) || strings.IndexByte(path[dot+1:], '/') >= 0 {
		return path
	}
	return path[:dot]
}

// collapse resolves ".." segments; false when they climb above the start.
func collapse(path string) (string, bool) {
	parts := make([]string, 0, 8)
	for part := range strings.SplitSeq(path, "/") {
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

func isDrivePath(path string) bool {
	return len(path) >= 3 && isLetter(path[0]) && path[1] == ':' && path[2] == '/'
}

// NewResolver maps paths as TeX prints them (relative to the main file,
// absolute in a build folder, or without the ".tex" extension) to one of
// paths, the project's files. It rejects files outside the project, such as
// installed packages.
//
// mainFile is the main file's path in the project. TeX runs in its folder, so
// relative paths in the log are relative to that folder.
func NewResolver(paths []string, mainFile string) func(string) (string, bool) {
	known := make(map[string]bool, len(paths))
	// A stem names its file only when one file has it.
	stems := make(map[string]string, len(paths))
	ambiguous := map[string]bool{}
	for _, path := range paths {
		known[path] = true
		stem := withoutExtension(path)
		if _, seen := stems[stem]; seen {
			ambiguous[stem] = true
		}
		stems[stem] = path
	}
	lookup := func(path string) (string, bool) {
		if known[path] {
			return path, true
		}
		if file, ok := stems[path]; ok && !ambiguous[path] {
			return file, true
		}
		return "", false
	}
	base := ""
	if mainFile != "" {
		main := normalize(mainFile)
		if slash := strings.LastIndexByte(main, '/'); slash >= 0 {
			base = main[:slash]
		}
	}
	return func(raw string) (string, bool) {
		path := normalize(trim(raw))
		if path == "" {
			return "", false
		}
		if !strings.HasPrefix(path, "/") && !isDrivePath(path) {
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
