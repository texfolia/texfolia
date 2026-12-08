import type { Db } from "@texfolia/db";
import { project, projectNode } from "@texfolia/db/schema";
import { and, eq, isNull } from "drizzle-orm";

import {
  invalidateSourceBuild,
  notifyProjectMetadataChanged,
} from "#/lib/builds/client";
import {
  assertSourcePath,
  encodeSource,
  hashSource,
  maxSourceFileBytes,
  sourceHashFromKey,
} from "#/lib/storage";
import {
  checkProjectQuota,
  commitSources,
  prepareSourceBytes,
  retireSources,
} from "#/lib/storage/server";

import { lockProject } from "./access";
import { createProjectNode } from "./nodes.server";
import { projectNodePaths } from "./paths";

export type ProjectFileWrite = {
  path: string;
  kind: "text" | "binary";
  bytes: Uint8Array<ArrayBuffer>;
};

export type ProjectFileWritten = {
  path: string;
  status: "created" | "updated" | "unchanged";
};

/** At most this many files in one batch. */
export const maxWriteFiles = 100;

type Node = typeof projectNode.$inferSelect;

/**
 * Creates or replaces many files in one call, creating missing folders. A file
 * whose saved content already has the same SHA-256 is left alone, so rewriting
 * a whole project only stores what changed and the compiler's warm slots keep
 * their copies. Text files that exist are saved through the collaboration room,
 * so open editors see the change; binary files are replaced in storage.
 *
 * Every path is checked before anything is written. Files are then written in
 * order, each with the usual size, quota and conflict checks; a failure stops
 * the batch and names what was already written.
 */
export async function writeProjectFiles({
  db,
  env,
  projectId,
  userId,
  agentName,
  files,
  signal,
}: {
  db: Db;
  env: Pick<Env, "SOURCES" | "COLLABORATION">;
  projectId: string;
  userId: string;
  /** Who collaborators see making text edits. */
  agentName: string;
  files: readonly ProjectFileWrite[];
  signal?: AbortSignal;
}): Promise<ProjectFileWritten[]> {
  if (files.length === 0) throw new Error("Pass at least one file.");
  if (files.length > maxWriteFiles)
    throw new Error(`Write at most ${maxWriteFiles} files at once.`);
  const seen = new Set<string>();
  for (const file of files) {
    assertSourcePath(file.path);
    const key = file.path.toLowerCase();
    if (seen.has(key)) throw new Error(`Duplicate path: ${file.path}`);
    seen.add(key);
    if (file.bytes.byteLength > maxSourceFileBytes)
      throw new Error(
        `${file.path}: File exceeds ${maxSourceFileBytes / 1024 / 1024} MiB.`,
      );
    if (file.kind === "text") {
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(file.bytes);
      } catch {
        throw new Error(`${file.path}: Text files must be UTF-8.`);
      }
    }
  }
  for (const file of files) {
    const segments = file.path.split("/");
    for (let depth = 1; depth < segments.length; depth++) {
      const folder = segments.slice(0, depth).join("/").toLowerCase();
      if (seen.has(folder))
        throw new Error(`File and folder conflict: ${file.path}`);
    }
  }

  signal?.throwIfAborted();
  const nodes = await db.query.projectNode.findMany({
    where: { projectId, deletedAt: { isNull: true } },
  });
  const root = nodes.find(
    (node) => node.parentId === null && node.kind === "folder",
  );
  if (!root) throw new Error("Project root not found");
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const byPath = new Map<string, Node>();
  for (const [id, path] of projectNodePaths(nodes)) {
    const node = byId.get(id);
    if (node?.parentId) byPath.set(path.toLowerCase(), node);
  }
  for (const file of files) {
    const segments = file.path.split("/");
    for (let depth = 1; depth < segments.length; depth++) {
      const existing = byPath.get(
        segments.slice(0, depth).join("/").toLowerCase(),
      );
      if (existing && existing.kind !== "folder")
        throw new Error(
          `${file.path}: ${segments.slice(0, depth).join("/")} is a file, not a folder.`,
        );
    }
    const existing = byPath.get(file.path.toLowerCase());
    if (existing?.kind === "folder")
      throw new Error(`${file.path}: A folder exists at this path.`);
    if (existing && existing.kind !== file.kind)
      throw new Error(
        `${file.path}: A ${existing.kind} file exists at this path. Delete it first to replace it with a ${file.kind} file.`,
      );
  }

  /** Resolves a path's parent folder, creating missing folders on the way. */
  async function parentOf(path: string) {
    const segments = path.split("/");
    let parentId = root!.id;
    for (let depth = 1; depth < segments.length; depth++) {
      const folderPath = segments.slice(0, depth).join("/");
      const existing = byPath.get(folderPath.toLowerCase());
      if (existing) {
        parentId = existing.id;
        continue;
      }
      const created = await createProjectNode({
        db,
        ownerId: userId,
        bucket: env.SOURCES,
        data: {
          id: crypto.randomUUID(),
          projectId,
          parentId,
          name: segments[depth - 1]!,
          kind: "folder",
        },
      });
      byPath.set(folderPath.toLowerCase(), {
        ...root!,
        id: created.id,
        parentId,
        name: created.name,
        kind: "folder",
        objectKey: null,
        sizeBytes: 0n,
      });
      parentId = created.id;
    }
    return { parentId, name: segments.at(-1)! };
  }

  const written: ProjectFileWritten[] = [];
  for (const file of files) {
    try {
      signal?.throwIfAborted();
      const existing = byPath.get(file.path.toLowerCase());
      const hash = await hashSource(file.bytes);
      if (
        existing &&
        (sourceHashFromKey(existing.objectKey) === hash ||
          (!existing.objectKey && file.bytes.byteLength === 0))
      ) {
        written.push({ path: file.path, status: "unchanged" });
        continue;
      }
      if (existing?.kind === "text") {
        await env.COLLABORATION.getByName(projectId).saveSource({
          userId,
          name: agentName,
          data: {
            projectId,
            nodeId: existing.id,
            expectedObjectKey: existing.objectKey,
            content: encodeSource(file.bytes),
          },
        });
        written.push({ path: file.path, status: "updated" });
      } else if (existing) {
        await replaceBinary({ db, env, projectId, userId, existing, file });
        written.push({ path: file.path, status: "updated" });
      } else {
        const { parentId, name } = await parentOf(file.path);
        const created = await createProjectNode({
          db,
          ownerId: userId,
          bucket: env.SOURCES,
          data: {
            id: crypto.randomUUID(),
            projectId,
            parentId,
            name,
            kind: file.kind,
            content: encodeSource(file.bytes),
          },
        });
        byPath.set(file.path.toLowerCase(), {
          ...root,
          id: created.id,
          parentId,
          name,
          kind: file.kind,
        });
        written.push({ path: file.path, status: "created" });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const done = written.filter((entry) => entry.status !== "unchanged");
      throw new Error(
        `${file.path}: ${message}${done.length ? ` Already written: ${done.map((entry) => entry.path).join(", ")}.` : " Nothing was written."}`,
        { cause: error },
      );
    }
  }
  return written;
}

/** Points a binary file at new content, if nobody changed it meanwhile. */
async function replaceBinary({
  db,
  env,
  projectId,
  userId,
  existing,
  file,
}: {
  db: Db;
  env: Pick<Env, "SOURCES">;
  projectId: string;
  userId: string;
  existing: Node;
  file: ProjectFileWrite;
}) {
  const upload = await prepareSourceBytes(projectId, file.bytes);
  await commitSources({
    db,
    bucket: env.SOURCES,
    projectId,
    uploads: [upload],
    run: async (tx) => {
      const locked = await lockProject({ tx, projectId, userId });
      const [row] = await tx
        .select({
          objectKey: projectNode.objectKey,
          sizeBytes: projectNode.sizeBytes,
        })
        .from(projectNode)
        .where(
          and(
            eq(projectNode.id, existing.id),
            eq(projectNode.projectId, projectId),
            isNull(projectNode.deletedAt),
          ),
        )
        .for("update");
      if (!row || row.objectKey !== existing.objectKey)
        throw new Error("File changed on the server. Try again.");
      await checkProjectQuota(tx, locked, {
        previousSize: row.sizeBytes,
        sizeBytes: upload.sizeBytes,
      });
      await tx
        .update(projectNode)
        .set({
          objectKey: upload.objectKey,
          sizeBytes: upload.sizeBytes,
          updatedAt: new Date(),
        })
        .where(eq(projectNode.id, existing.id));
      await retireSources(tx, projectId, [row.objectKey]);
      await tx
        .update(project)
        .set({ updatedAt: new Date() })
        .where(eq(project.id, projectId));
    },
  });
  await Promise.all([
    invalidateSourceBuild(projectId),
    notifyProjectMetadataChanged(projectId),
  ]);
}
