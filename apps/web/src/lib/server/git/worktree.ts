import type fs from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import type { S3Client } from "@aws-sdk/client-s3";
import { and, eq, isNull } from "drizzle-orm";
import git from "isomorphic-git";

import { readDocument, storedRevision } from "#lib/server/collaboration.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import { project, projectNode } from "#lib/server/db/schema.ts";
import { readMerge } from "#lib/server/git/merge.ts";
import type { Repository } from "#lib/server/git/repository.ts";
import { sha256Hex } from "#lib/server/projects/access.ts";
import {
  deleteProjectNode,
  eachStored,
  listProjectNodes,
  type ProjectNodeWithPath,
  readNodeBytes,
  writeProjectFileByPath,
} from "#lib/server/projects/tree.ts";
import { sourceContent } from "#lib/server/projects/uploads.ts";

/** The blobs that the last commit and the index hold at each path. */
export async function trackedFiles(opts: { fs: typeof fs; dir: string }) {
  const files = new Map<string, { head?: string; stage?: string }>();
  await git.walk({
    ...opts,
    trees: [git.TREE({ ref: "HEAD" }), git.STAGE()],
    map: async (path, entries) => {
      const [head, stage] = await Promise.all(
        entries.map(async (entry) =>
          (await entry?.type()) === "blob" ? entry?.oid() : undefined,
        ),
      );
      if (head || stage) files.set(path, { head, stage });
    },
  });
  return files;
}

/** A path as the last commit, the index and the project have it. */
export interface GitFile {
  path: string;
  /** The IDs of its blobs. */
  head?: string;
  stage?: string;
  /** Null when the project has a version that neither of those blobs holds. */
  work?: string | null;
  ignored?: boolean;
  /** Reads the project's version. */
  read: () => Promise<Uint8Array>;
}

/**
 * Compares the project with Git. Storage names files by their hash, so only
 * versions that Git does not have are ever read from it. `live` takes the text
 * that is not stored yet from its document.
 */
export async function compareWorktree(
  { db, sources, projectId, gitOptions }: Repository,
  { live = false } = {},
) {
  const nodes = await listProjectNodes(db, projectId);
  const drafts = new Map<string, { text: string; revision: string }>();
  await eachStored(
    live ? nodes.filter(({ draft }) => draft) : [],
    async (node) =>
      drafts.set(node.id, await readDocument(db, sources, projectId, node)),
  );
  const readBlob = async (oid: string) =>
    (await git.readBlob({ ...gitOptions, oid })).blob;
  const emptyRevision = await sha256Hex("");

  const files = new Map<string, GitFile>();
  for (const [path, blobs] of await trackedFiles(gitOptions))
    files.set(path, { path, ...blobs, read: async () => new Uint8Array() });
  for (const node of nodes) {
    if (node.kind === "folder") continue;
    const { path, objectKey } = node;
    if (path.split("/").some((segment) => segment.toLowerCase() === ".git"))
      throw new Error("Project paths cannot contain .git when using Git.");
    const { head, stage } = files.get(path) ?? {};
    const draft = drafts.get(node.id);
    const revision = draft?.revision ?? (storedRevision(node) || emptyRevision);
    let work: string | null = null;
    for (const oid of new Set([stage, head]))
      if (oid && (await sha256Hex(await readBlob(oid))) === revision) {
        work = oid;
        break;
      }
    files.set(path, {
      path,
      head,
      stage,
      work,
      read: async () =>
        work
          ? readBlob(work)
          : draft
            ? new TextEncoder().encode(draft.text)
            : readNodeBytes(sources, objectKey),
    });
  }

  await writeWorktree(
    gitOptions.dir,
    [...files.values()].filter(({ path }) => basename(path) === ".gitignore"),
  );
  for (const file of files.values())
    if (!file.head && !file.stage)
      file.ignored = await git.isIgnored({
        ...gitOptions,
        filepath: file.path,
      });
  // Git lists a folder's files before a file whose name continues the folder's.
  const order = ({ path }: GitFile) => path.replaceAll("/", "\0");
  return {
    nodes,
    files: [...files.values()].toSorted((a, b) =>
      order(a) < order(b) ? -1 : 1,
    ),
  };
}

/** Writes the project's files where Git expects them. */
export const writeWorktree = (dir: string, files: GitFile[]) =>
  eachStored(files, async ({ path, work, read }) => {
    if (work === undefined) return;
    const target = join(dir, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, await read());
  });

/** A file that Git wrote, which live documents and cleanup need to know of. */
export type WrittenFile = {
  nodeId: string;
  path: string;
  objectKey: string;
  kind: "text" | "binary";
};

export async function syncWorktreeToProject(
  db: Db | Transaction,
  sources: S3Client,
  projectId: string,
  files: Map<string, Uint8Array>,
  written: WrittenFile[],
  snapshot?: ProjectNodeWithPath[],
) {
  if (snapshot) {
    await db
      .select({ id: projectNode.id })
      .from(projectNode)
      .where(
        and(
          eq(projectNode.projectId, projectId),
          isNull(projectNode.deletedAt),
        ),
      )
      .for("update");
    await db
      .select({ id: project.id })
      .from(project)
      .where(eq(project.id, projectId))
      .for("update");
  }
  const existing = await listProjectNodes(db, projectId);
  const byPath = new Map(existing.map((n) => [n.path, n]));

  if (
    snapshot &&
    (snapshot.length !== existing.length ||
      snapshot.some((node) => {
        const current = byPath.get(node.path);
        return current?.id !== node.id || current.objectKey !== node.objectKey;
      }))
  )
    throw new Error(
      "Project files changed while Git was running. Retry with the latest revision.",
    );

  for (const [relPath, bytes] of files) {
    const node = byPath.get(relPath);
    const { kind, content } =
      node?.kind === "binary"
        ? { kind: node.kind, content: bytes }
        : sourceContent(relPath, bytes);
    if (node && node.objectKey?.endsWith(`/${await sha256Hex(bytes)}`))
      continue;
    if (node && node.kind !== kind)
      throw new Error(`Cannot replace file type for ${relPath}.`);
    const saved = await writeProjectFileByPath(
      db,
      sources,
      projectId,
      relPath,
      content,
      { kind, expectedObjectKey: node?.objectKey },
    );
    written.push({ ...saved, kind });
  }

  for (const [relPath, node] of byPath) {
    if (node.kind !== "folder" && !files.has(relPath)) {
      await deleteProjectNode(db, projectId, node.id);
    }
  }
}

export async function requireCleanWorktree(dir: string, files: GitFile[]) {
  if (await readMerge(dir))
    throw new Error(
      "Finish or abort the merge before changing the working tree.",
    );
  if (
    files.some(
      ({ head, stage, work, ignored }) =>
        !ignored && (head !== work || head !== stage),
    )
  )
    throw new Error(
      "Commit your changes before switching branches or pulling.",
    );
}
