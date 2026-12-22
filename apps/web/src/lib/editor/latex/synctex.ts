import { readSyncTex } from "@texfolia/synctex";

// The compiler runs in <temporary root>/source; never resolve by basename.
// Paths outside the project, such as installed packages, resolve to nothing.
function projectInput(projectPaths: Iterable<string>) {
  const paths = new Set(projectPaths);
  return (input: string) => {
    const relative = input.replace(/^.*\/texfolia-[^/]+\/source\//, "");
    if (relative.startsWith("/")) return undefined;
    const parts: string[] = [];
    for (const part of relative.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") {
        if (!parts.length) return undefined;
        parts.pop();
      } else parts.push(part);
    }
    const path = parts.join("/");
    return paths.has(path) ? path : undefined;
  };
}

/**
 * Reads a build's SyncTeX file, keeping only the project's own sources.
 * Rejects when the file is damaged or maps no project file, so the PDF just
 * goes without navigation.
 */
export async function loadSyncTex(
  source: Blob | Response,
  projectPaths: Iterable<string>,
) {
  const synctex = await readSyncTex(source, {
    resolveInput: projectInput(projectPaths),
    // About 6,500 pages of dense text, read in the peak memory the old
    // 2,500-page limit allowed (about 200 MB). Larger maps cost more memory
    // than navigation is worth.
    maxBytes: 256 * 1024 * 1024,
    maxNodes: 8_000_000,
  });
  if (!synctex.files.length)
    throw new Error("SyncTeX has no usable source locations");
  return synctex;
}
