import type fs from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { S3Client } from "@aws-sdk/client-s3";
import { and, eq, isNull } from "drizzle-orm";
import git from "isomorphic-git";

import type { Db, Transaction } from "#lib/server/db/index.ts";
import { project, projectNode } from "#lib/server/db/schema.ts";
import { readMerge } from "#lib/server/git/merge.ts";
import { sha256Hex } from "#lib/server/projects/access.ts";
import {
  deleteProjectNode,
  listProjectNodes,
  type ProjectNodeWithPath,
  readNodeBytes,
  writeProjectFileByPath,
} from "#lib/server/projects/tree.ts";
import { sourceContent } from "#lib/server/projects/uploads.ts";

export async function writeProjectWorktreeToFs(
  db: Db | Transaction,
  sources: S3Client,
  projectId: string,
  dir: string,
) {
  const nodes = await listProjectNodes(db, projectId);
  for (const file of nodes) {
    if (file.kind === "folder") continue;
    if (
      file.path.split("/").some((segment) => segment.toLowerCase() === ".git")
    ) {
      throw new Error("Project paths cannot contain .git when using Git.");
    }
    const target = join(dir, file.path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, await readNodeBytes(sources, file.objectKey));
  }
  return nodes;
}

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

export async function requireCleanWorktree(opts: {
  fs: typeof fs;
  dir: string;
}) {
  if (await readMerge(opts.dir))
    throw new Error(
      "Finish or abort the merge before changing the working tree.",
    );
  const matrix = await git.statusMatrix(opts);
  if (
    matrix.some(
      ([, head, workdir, stage]) => head !== workdir || head !== stage,
    )
  ) {
    throw new Error(
      "Commit your changes before switching branches or pulling.",
    );
  }
}
