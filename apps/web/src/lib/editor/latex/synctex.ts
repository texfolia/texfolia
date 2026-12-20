import { readSyncTex, type SyncTex, type SyncTexBox } from "@texfolia/synctex";

type BuildSnapshot = {
  artifacts?: {
    id: string;
    pdf?: string | null;
    files: { path: string }[];
  } | null;
};

export type { SyncTex, SyncTexBox };

/** Async SyncTeX interface backed by the SyncTeX Web Worker. */
export type SyncTexHandle = {
  /** Stable identity for the build artifact URL. */
  readonly key: string;
  /** Whether the worker has finished loading and validating this artifact. */
  readonly ready: boolean;
  /** Starts loading now, ahead of a likely jump. */
  prefetch: () => void;
  forward: (path: string, line: number) => Promise<SyncTexBox | null>;
  inverse: (page: number, x: number, y: number) => Promise<SyncTexBox | null>;
};

export type SyncTexWorkerRequest =
  | { id: number; type: "load"; url: string; paths: string[] }
  | { id: number; type: "clear" }
  | { id: number; type: "forward"; url: string; path: string; line: number }
  | {
      id: number;
      type: "inverse";
      url: string;
      page: number;
      x: number;
      y: number;
    };

export type SyncTexWorkerResponse =
  | { id: number; type: "load"; ok: boolean; aborted?: boolean }
  | { id: number; type: "clear" }
  | { id: number; type: "forward"; box: SyncTexBox | null }
  | { id: number; type: "inverse"; box: SyncTexBox | null };

// The compiler runs in <temporary root>/source; never resolve by basename.
// Paths outside the project, such as installed packages, resolve to nothing.
export function projectInput(projectPaths: Iterable<string>) {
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

export function syncTexArtifact({
  build,
  pdfBuildId,
}: {
  build: BuildSnapshot | null;
  pdfBuildId: string | null;
}) {
  const artifacts = build?.artifacts;
  if (!artifacts?.pdf || artifacts.id !== pdfBuildId) return null;
  const stem = artifacts.pdf.replace(/\.pdf$/i, "");
  return (
    artifacts.files.find((file) => file.path === `${stem}.synctex.gz`) ??
    artifacts.files.find((file) => file.path === `${stem}.synctex`) ??
    null
  );
}

/**
 * Reads a build's SyncTeX file, keeping only the project's own sources.
 * Rejects when the file is damaged or maps no project file, so the PDF just
 * goes without navigation.
 */
export async function loadSyncTex(
  source: Blob | Response,
  projectPaths: Iterable<string>,
  signal?: AbortSignal,
) {
  const synctex = await readSyncTex(source, {
    resolveInput: projectInput(projectPaths),
    // About 6,500 pages of dense text, read in the peak memory the old
    // 2,500-page limit allowed (about 200 MB). Larger maps cost more memory
    // than navigation is worth.
    maxBytes: 256 * 1024 * 1024,
    maxNodes: 8_000_000,
    signal,
  });
  if (!synctex.files.length)
    throw new Error("SyncTeX has no usable source locations");
  return synctex;
}

/** The PDF box for a source line, or null. */
export function sourceToPdf(synctex: SyncTex, path: string, line: number) {
  return synctex.forward(path, line)[0] ?? null;
}

/** The source line under a click, within 24 PDF points of its text. */
export function pdfToSource(
  synctex: SyncTex,
  page: number,
  x: number,
  y: number,
) {
  return synctex.inverse(page, x, y, { maxDistance: 24 });
}

// Normalized coordinates in the unrotated PDF page, then in its rendered view.
export function rotatePdfPoint(x: number, y: number, rotation: number) {
  switch (((rotation % 360) + 360) % 360) {
    case 90:
      return { x: 1 - y, y: x };
    case 180:
      return { x: 1 - x, y: 1 - y };
    case 270:
      return { x: y, y: 1 - x };
    default:
      return { x, y };
  }
}
