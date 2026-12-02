package latexlog

import (
	"path"
	"strings"
)

// NewResolver maps paths as TeX prints them (relative to the main file,
// absolute in a build folder, or without the ".tex" extension) to one of
// paths, the project's files. It rejects files outside the project, such as
// installed packages.
//
// mainFile is the main file's path in the project. TeX runs in its folder, so
// relative paths in the log are relative to that folder.
func NewResolver(paths []string, mainFile string) func(string) (string, bool) {
	// Each file by its path, and by its path without the extension when no
	// other file has that stem ("" when one does).
	files := make(map[string]string, 2*len(paths))
	for _, name := range paths {
		stem := strings.TrimSuffix(name, path.Ext(name))
		if _, taken := files[stem]; taken {
			files[stem] = ""
		} else {
			files[stem] = name
		}
	}
	for _, name := range paths {
		files[name] = name
	}
	lookup := func(name string) (string, bool) {
		file := files[name]
		return file, file != ""
	}
	base := path.Dir(clean(mainFile))
	return func(raw string) (string, bool) {
		name := clean(strings.TrimSpace(raw))
		if name == "." {
			return "", false
		}
		if !strings.HasPrefix(name, "/") && !(len(name) >= 3 && isLetter(name[0]) && name[1] == ':' && name[2] == '/') {
			relative := name
			if base != "." {
				relative = path.Join(base, name)
			}
			if relative != ".." && !strings.HasPrefix(relative, "../") {
				if file, ok := lookup(relative); ok {
					return file, true
				}
			}
		}
		// Absolute paths end with the project path, after the build folder.
		for rest := name; ; {
			slash := strings.IndexByte(rest, '/')
			if slash < 0 {
				return "", false
			}
			if rest = rest[slash+1:]; rest != "" {
				if file, ok := lookup(rest); ok {
					return file, true
				}
			}
		}
	}
}

// clean removes quotes, "." segments and doubled slashes.
func clean(name string) string {
	name = strings.TrimSuffix(strings.TrimPrefix(name, `"`), `"`)
	return path.Clean(strings.ReplaceAll(name, `\`, "/"))
}
