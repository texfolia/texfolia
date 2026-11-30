export type ProjectFileResolverOptions = {
  /**
   * The main file's project path. TeX runs in its folder, so relative paths
   * in the log are relative to that folder.
   */
  mainFile?: string;
};

/** Removes quotes, `./` segments and doubled slashes. */
function normalize(path: string) {
  return path
    .replace(/^"|"$/g, "")
    .replace(/\\/g, "/")
    .replace(/\/{2,}/g, "/")
    .replace(/(^|\/)(?:\.\/)+/g, "$1");
}

function withoutExtension(path: string) {
  return path.replace(/\.[^/.]+$/, "");
}

/** Resolves `..` segments; undefined when they climb above the start. */
function collapse(path: string) {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "..") {
      if (!parts.length) return undefined;
      parts.pop();
    } else if (part !== ".") parts.push(part);
  }
  return parts.join("/");
}

/**
 * Maps paths as TeX prints them (relative to the main file, absolute in a
 * build folder, or without the `.tex` extension) to one of `paths`. Returns
 * undefined for files outside the project, such as installed packages.
 */
export function projectFileResolver(
  paths: Iterable<string>,
  options: ProjectFileResolverOptions = {},
): (path: string) => string | undefined {
  const known = new Set<string>();
  // A stem names its file only when one file has it.
  const stems = new Map<string, string | null>();
  for (const path of paths) {
    known.add(path);
    const stem = withoutExtension(path);
    stems.set(stem, stems.has(stem) ? null : path);
  }
  const lookup = (path: string) =>
    known.has(path) ? path : (stems.get(path) ?? undefined);
  const main = options.mainFile ? normalize(options.mainFile) : "";
  const base = main.includes("/") ? main.slice(0, main.lastIndexOf("/")) : "";

  return (raw) => {
    const path = normalize(raw.trim());
    if (!path) return undefined;
    if (!path.startsWith("/") && !/^[A-Za-z]:\//.test(path)) {
      const relative = collapse(base ? `${base}/${path}` : path);
      const match = relative === undefined ? undefined : lookup(relative);
      if (match) return match;
    }
    // Absolute paths end with the project path, after the build folder.
    for (
      let offset = path.indexOf("/");
      offset !== -1;
      offset = path.indexOf("/", offset + 1)
    ) {
      const match = lookup(path.slice(offset + 1));
      if (match) return match;
    }
  };
}
