import type { CompileEngine } from "@texfolia/contracts";
import type { Db } from "@texfolia/db";
import type { projectNode } from "@texfolia/db/schema";
import type { z } from "zod";

import {
  assertProjectSourcePaths,
  projectMetadataVersion,
  projectPaths,
} from "#/lib/projects";
import { readProjectMetadata } from "#/lib/projects/server";
import { lockProject } from "#/lib/projects/server";
import { sourceHashFromKey } from "#/lib/storage";

import { compileDeltaSchema, hashSource } from "./source-sync";

type CompileTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type CompileSourceOptions = {
  db: Db;
  projectId: string;
  userId: string;
  mainFile: string;
  sourceRevision: number;
  client?: { version: string; delta: z.infer<typeof compileDeltaSchema> };
};

export type CompileSnapshot = Omit<
  z.infer<typeof compileDeltaSchema>,
  "files"
> & {
  files: Record<
    string,
    z.infer<typeof compileDeltaSchema>["files"][string] & { size?: number }
  >;
  resync: boolean;
  engine: CompileEngine;
};

export async function compileMetadataVersion({
  tx,
  projectId,
  userId,
}: {
  tx: CompileTransaction;
  projectId: string;
  userId: string;
}) {
  const metadata = await readProjectMetadata({ tx, projectId, userId });
  assertProjectSourcePaths(metadata.nodes);
  return projectMetadataVersion(metadata);
}

export async function buildSnapshot(options: {
  projectId: string;
  engine: CompileEngine;
  mainFile: string;
  sourceRevision: number;
  version: string;
  nodes: (typeof projectNode.$inferSelect)[] | null;
  client?: { version: string; delta: z.infer<typeof compileDeltaSchema> };
}): Promise<{ sources: CompileSnapshot; version: string }> {
  const {
    projectId,
    engine,
    mainFile,
    sourceRevision,
    version,
    nodes,
    client,
  } = options;
  if (client && !nodes)
    return { version, sources: { ...client.delta, resync: false, engine } };
  const saved = nodes ?? [];
  assertProjectSourcePaths(saved);
  const paths = projectPaths(saved);
  if (
    !paths.size ||
    paths.size > 200 ||
    ![...paths.values()].includes(mainFile)
  )
    throw new Error("Provide 1–200 files including mainFile");
  if (
    saved.reduce((size, node) => size + node.sizeBytes, 0n) >=
    10n * 1024n * 1024n
  )
    throw new Error("Project exceeds the compiler's 10 MiB source limit");
  const files: CompileSnapshot["files"] = {};
  for (const node of saved) {
    const path = paths.get(node.id);
    if (!path) continue;
    const prefix = `projects/${projectId}/sources/`;
    const hash = node.objectKey?.startsWith(prefix)
      ? sourceHashFromKey(node.objectKey)
      : null;
    if (node.objectKey && !hash) throw new Error("Saved source hash mismatch");
    Object.defineProperty(files, path, {
      enumerable: true,
      value:
        hash && node.objectKey
          ? { hash, key: node.objectKey, size: Number(node.sizeBytes) }
          : { hash: await hashSource(new Uint8Array()), content: "" },
    });
  }
  return {
    version,
    sources: {
      engine,
      mainFile,
      baseRevision: sourceRevision,
      revision: sourceRevision + 1,
      files,
      deleted: [],
      resync: true,
    },
  };
}

export async function compileSources(
  options: CompileSourceOptions,
): Promise<{ sources: CompileSnapshot; version: string }> {
  const { db, projectId, userId, mainFile, sourceRevision, client } = options;
  const { version, nodes, engine } = await db.transaction(async (tx) => {
    const { engine } = await lockProject({ tx, projectId, userId });
    const version = await compileMetadataVersion({ tx, projectId, userId });
    return {
      engine,
      version,
      nodes:
        version === client?.version
          ? null
          : await tx.query.projectNode.findMany({
              where: { projectId, deletedAt: { isNull: true } },
            }),
    };
  });
  return buildSnapshot({
    projectId,
    engine,
    mainFile,
    sourceRevision,
    version,
    nodes,
    client,
  });
}

export function sourcesCurrent({
  db,
  version,
  ...request
}: Pick<CompileSourceOptions, "db" | "projectId" | "userId"> & {
  version: string;
}) {
  return db.transaction(
    async (tx) =>
      (await compileMetadataVersion({ tx, ...request })) === version,
  );
}

export async function compileResync(options: CompileSourceOptions) {
  return (await compileSources(options)).sources;
}
