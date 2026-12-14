/**
 * Project paths for uploaded files, given each file's path inside what was
 * chosen (`relativePath` from the file input). When every file sits in one
 * top-level folder, as after dropping or picking a folder, that folder is the
 * project: it is stripped from the paths and suggested as the project name.
 */
export function projectUploadPaths(paths: readonly string[]) {
  const first = paths[0]?.split("/")[0] ?? "";
  const shared =
    paths.length > 0 &&
    paths.every((path) => path.includes("/") && path.split("/")[0] === first);
  if (shared) {
    return {
      name: first,
      paths: paths.map((path) => path.slice(first.length + 1)),
    };
  }
  return {
    name: paths.length === 1 ? (paths[0] ?? "").replace(/\.[^./]+$/, "") : "",
    paths: [...paths],
  };
}
