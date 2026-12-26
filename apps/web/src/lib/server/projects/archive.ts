import type { S3Client } from "@aws-sdk/client-s3";
import { unzipSync, Zip, ZipDeflate, ZipPassThrough } from "fflate";

import { RequestError } from "#lib/request-error.ts";
import { readDocument } from "#lib/server/collaboration.ts";
import type { Db } from "#lib/server/db/index.ts";
import type { StarterFile } from "#lib/server/projects/lifecycle.ts";
import {
  listProjectNodes,
  normalizeRelativePath,
  type ProjectNodeWithPath,
  readNodeBytes,
} from "#lib/server/projects/tree.ts";
import { sourceContent } from "#lib/server/projects/uploads.ts";

const mebibyte = 1024 * 1024;
/** What an archive may unpack to. A Worker has 128 MiB for all of its work. */
const MAX_UNPACKED_BYTES = 64 * mebibyte;
const MAX_ENTRIES = 1000;

/** What operating systems and Git add to a folder. */
const NOT_SOURCES =
  /(^|\/)(__MACOSX|\.git)(\/|$)|(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i;

const compressed = /\.(png|jpe?g|gif|webp|avif|pdf|woff2?|zip|gz)$/i;

export const isArchive = (name: string) => /\.zip$/i.test(name);

/** Not every tool marks its names as UTF-8. The rest are read as Latin-1. */
function decodeName(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("latin1").decode(bytes);
  }
}

/**
 * Reads the files and folders of a ZIP archive. Archives of one folder that is
 * named like the archive, as desktops and GitHub make them, are unpacked from
 * inside that folder.
 */
export function readArchive(name: string, bytes: Uint8Array): StarterFile[] {
  let unpacked = 0;
  let entries: [string, Uint8Array][];
  try {
    const paths: string[] = [];
    const contents = unzipSync(bytes, {
      filenameDecoder: decodeName,
      filter: ({ name: path, originalSize, attrs }) => {
        if (NOT_SOURCES.test(path.replaceAll("\\", "/"))) return false;
        if (((attrs >>> 16) & 0xf000) === 0xa000)
          throw new RequestError(
            400,
            `The archive has a symbolic link, which projects do not support: ${path}`,
          );
        unpacked += originalSize;
        if (unpacked > MAX_UNPACKED_BYTES)
          throw new RequestError(
            413,
            `The archive unpacks to more than ${MAX_UNPACKED_BYTES / mebibyte} MiB.`,
          );
        paths.push(path);
        if (paths.length > MAX_ENTRIES)
          throw new RequestError(
            413,
            `The archive has more than ${MAX_ENTRIES} files.`,
          );
        return true;
      },
    });
    entries = paths.map((path) => [path, contents[path]!]);
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, "This is not a ZIP archive that can be read.");
  }

  const seen = new Set<string>();
  const files = entries.map(([entry, content]): StarterFile => {
    const folder = /[/\\]$/.test(entry);
    const path = normalizeRelativePath(entry.replace(/[/\\]+$/, ""));
    if (!path)
      throw new RequestError(
        400,
        `The archive has a path that projects do not support: ${entry}`,
      );
    // Names in a folder differ by more than case.
    if (seen.has(path.toLowerCase()))
      throw new RequestError(400, `The archive has ${path} twice.`);
    seen.add(path.toLowerCase());
    return folder
      ? { path, kind: "folder" }
      : { path, ...sourceContent(path, content) };
  });

  const stem = name.replace(/\.zip$/i, "").replace(/ ?\(\d+\)$/, "");
  const wrapped = files.every(
    ({ path, kind }) =>
      path.startsWith(`${stem}/`) || (path === stem && kind === "folder"),
  );
  const unwrapped = wrapped
    ? files.flatMap((file) =>
        file.path === stem
          ? []
          : [{ ...file, path: file.path.slice(stem.length + 1) }],
      )
    : files;
  if (!unwrapped.some(({ kind }) => kind !== "folder"))
    throw new RequestError(400, "The archive has no files.");
  return unwrapped;
}

/**
 * Packs a project's files and empty folders as collaborators see them now. It
 * reads one file at a time, as the archive is downloaded.
 */
export async function exportProject(
  db: Db,
  sources: S3Client,
  projectId: string,
): Promise<ReadableStream<Uint8Array<ArrayBuffer>>> {
  const nodes = await listProjectNodes(db, projectId);
  const parents = new Set(nodes.map(({ parentId }) => parentId));
  const pending = nodes.filter(
    ({ id, kind }) => kind !== "folder" || !parents.has(id),
  );

  const read = async (node: ProjectNodeWithPath) =>
    node.kind === "text"
      ? new TextEncoder().encode(
          (await readDocument(db, sources, projectId, node)).text,
        )
      : readNodeBytes(sources, node.objectKey);

  let zip: Zip;
  return new ReadableStream({
    start(controller) {
      zip = new Zip((error, chunk, final) => {
        if (error) return controller.error(error);
        controller.enqueue(chunk as Uint8Array<ArrayBuffer>);
        if (final) controller.close();
      });
    },
    async pull() {
      const node = pending.shift();
      if (!node) return zip.end();
      const folder = node.kind === "folder";
      const content = folder ? new Uint8Array() : await read(node);
      const entry =
        folder || compressed.test(node.name)
          ? new ZipPassThrough(folder ? `${node.path}/` : node.path)
          : new ZipDeflate(node.path);
      entry.mtime = node.updatedAt;
      zip.add(entry);
      entry.push(content, true);
    },
    cancel() {
      zip.terminate();
    },
  });
}

/** The name of a project's archive, without what file systems refuse. */
export function archiveName(projectName: string) {
  const name = projectName
    // eslint-disable-next-line no-control-regex -- a name can hold any character
    .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, "-")
    .replace(/^[. ]+|[. ]+$/g, "");
  return `${name || "project"}.zip`;
}
