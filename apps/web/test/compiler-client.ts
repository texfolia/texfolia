import { eq } from "drizzle-orm";
import * as v from "valibot";

import { createDb } from "~/db";
import { project, projectNode, user } from "~/db/schema";
import {
  compileArchiveType,
  compileHeaders,
  type CompileJob,
  encodeCompileHeaders,
  readCompilePlacement,
  readCompileResponse,
} from "~/features/builds/compiler-protocol";
import { readSourceTree } from "~/features/builds/source-tree";
import type { CompileEngine } from "~/features/compile/engines";
import { engineTimingSchema } from "~/features/compile/telemetry-schema";
import { hashSource } from "~/lib/storage";
import { r2Endpoint } from "~/lib/storage/buckets";
import { s3Bucket } from "~/lib/storage/s3-bucket";

// Saves projects to Postgres and MinIO and compiles them through the Go
// service, listing their sources as the app does.
export type Files = Record<string, string | Uint8Array<ArrayBuffer>>;

const env = process.env;
export const databaseUrl =
  env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/postgres";
export const compilerUrl = env.COMPILER_URL ?? "http://127.0.0.1:8080";
export const compilerToken = env.COMPILER_TOKEN ?? "local_compiler_token";
/** The settings the app's withBuckets reads, to share the compiler's buckets. */
export const storageSettings = {
  R2_ACCOUNT_ID: env.R2_ACCOUNT_ID || "http://localhost:9000",
  R2_ACCESS_KEY_ID: env.R2_ACCESS_KEY_ID || "local_access_key_id",
  R2_SECRET_ACCESS_KEY: env.R2_SECRET_ACCESS_KEY || "local_secret_access_key",
  SOURCES_BUCKET: env.SOURCES_BUCKET ?? "texfolia-sources",
  ARTIFACTS_BUCKET: env.ARTIFACTS_BUCKET ?? "texfolia-compilations",
};
const bucket = (name: string) =>
  s3Bucket({
    endpoint: r2Endpoint(storageSettings.R2_ACCOUNT_ID),
    accessKeyId: storageSettings.R2_ACCESS_KEY_ID,
    secretAccessKey: storageSettings.R2_SECRET_ACCESS_KEY,
    region: "auto",
    bucket: name,
  });
const sources = bucket(storageSettings.SOURCES_BUCKET);
export const artifacts = bucket(storageSettings.ARTIFACTS_BUCKET);

async function withDb<T>(action: (db: ReturnType<typeof createDb>) => T) {
  const db = createDb(databaseUrl);
  try {
    return await action(db);
  } finally {
    await db.$client.end();
  }
}

/** Waits for the compiler to answer its health check. */
export async function compilerHealthy(timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (
    !(await fetch(new URL("/health", compilerUrl)).catch(() => null))?.ok
  ) {
    if (Date.now() > deadline)
      throw new Error(`No compiler answers at ${compilerUrl}`);
    await Bun.sleep(250);
  }
}

/**
 * Saves `files` into a project as the app does: each source under a new key
 * named by its hash, then its node in Postgres. Existing paths get the new
 * content; folders are created as needed.
 */
export async function saveFiles(projectId: string, files: Files) {
  await withDb(async (db) => {
    const nodes = await db
      .select()
      .from(projectNode)
      .where(eq(projectNode.projectId, projectId));
    const root = nodes.find((node) => node.parentId === null);
    if (!root) throw new Error(`Project ${projectId} has no root folder`);
    const byPath = new Map<string, (typeof nodes)[number]>();
    const pathOf = (node: (typeof nodes)[number]): string => {
      const parent = nodes.find((entry) => entry.id === node.parentId);
      return !parent || parent === root
        ? node.name
        : `${pathOf(parent)}/${node.name}`;
    };
    for (const node of nodes) if (node !== root) byPath.set(pathOf(node), node);
    const folder = async (path: string): Promise<string> => {
      if (!path) return root.id;
      const existing = byPath.get(path);
      if (existing) return existing.id;
      const slash = path.lastIndexOf("/");
      const [created] = await db
        .insert(projectNode)
        .values({
          projectId,
          parentId: await folder(path.slice(0, Math.max(slash, 0))),
          name: path.slice(slash + 1),
          kind: "folder",
          sizeBytes: 0n,
        })
        .returning();
      byPath.set(path, created!);
      return created!.id;
    };
    for (const [path, content] of Object.entries(files)) {
      const bytes =
        typeof content === "string"
          ? new TextEncoder().encode(content)
          : content;
      const objectKey = `projects/${projectId}/sources/${crypto.randomUUID()}-${await hashSource(bytes)}`;
      await sources.put(objectKey, bytes);
      const sizeBytes = BigInt(bytes.byteLength);
      const existing = byPath.get(path);
      if (existing) {
        await db
          .update(projectNode)
          .set({ objectKey, sizeBytes })
          .where(eq(projectNode.id, existing.id));
        continue;
      }
      const slash = path.lastIndexOf("/");
      const [created] = await db
        .insert(projectNode)
        .values({
          projectId,
          parentId: await folder(path.slice(0, Math.max(slash, 0))),
          name: path.slice(slash + 1),
          kind: typeof content === "string" ? "text" : "binary",
          objectKey,
          sizeBytes,
        })
        .returning();
      byPath.set(path, created!);
    }
  });
}

/** Saves a new project, with an owner of its own, and returns its ID. */
export async function saveProject(options: {
  files: Files;
  engine?: CompileEngine;
  mainFile?: string;
  projectId?: string;
}) {
  const projectId = options.projectId ?? crypto.randomUUID();
  const ownerId = `compiler-client-${projectId}`;
  await withDb(async (db) => {
    const now = new Date();
    await db.insert(user).values({
      id: ownerId,
      name: "Compiler test",
      email: `${ownerId}@example.com`,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(project).values({
      id: projectId,
      ownerId,
      name: `Compiler test ${projectId}`,
    });
    await db.insert(projectNode).values({
      projectId,
      parentId: null,
      name: "root",
      kind: "folder",
      sizeBytes: 0n,
    });
  });
  await saveFiles(projectId, options.files);
  return projectId;
}

/** Removes a saved project, its owner, and everything stored for it. */
export async function removeProject(projectId: string) {
  await withDb((db) =>
    db.delete(user).where(eq(user.id, `compiler-client-${projectId}`)),
  );
  for (const storage of [sources, artifacts]) {
    let cursor: string | undefined;
    do {
      const page = await storage.list({
        prefix: `projects/${projectId}/`,
        cursor,
      });
      await storage.delete(page.objects.map((object) => object.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
  }
}

/** The saved project's sources, read from Postgres as a build reads them. */
export async function savedSources(projectId: string) {
  const tree = await withDb((db) => readSourceTree(db, projectId));
  if (!tree) throw new Error(`Project ${projectId} is not saved`);
  return (await tree.snapshot()).sources;
}

/** Compiles a saved project on the compiler, as the build coordinator does. */
export async function compileOnCompiler(
  projectId: string,
  options: { engine?: CompileEngine; mainFile?: string; clean?: boolean } = {},
) {
  const id = crypto.randomUUID();
  const job: CompileJob = {
    projectId,
    engine: options.engine ?? "pdflatex",
    mainFile: options.mainFile ?? "main.tex",
    ...(options.clean ? { clean: true } : {}),
    sources: await savedSources(projectId),
  };
  const response = await fetch(new URL("/compile", compilerUrl), {
    method: "POST",
    headers: {
      ...encodeCompileHeaders({ id, timeoutMs: 60_000, priority: 0 }),
      Authorization: `Bearer ${compilerToken}`,
    },
    body: JSON.stringify(job),
  });
  if (!response.headers.get("Content-Type")?.startsWith(compileArchiveType))
    throw new Error(
      `Compiler returned ${response.status}: ${await response.text()}`,
    );
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const result = await readCompileResponse(response.body!, () => ({
    write: (bytes) => void chunks.push(new Uint8Array(bytes)),
  }));
  return {
    id,
    status: response.status,
    result,
    pdf: result.pdf === undefined ? undefined : Buffer.concat(chunks),
    placement: readCompilePlacement(response.headers),
    // Compilers send timing in result.json, and only rejections in a header.
    timing:
      result.timing ??
      v.parse(
        engineTimingSchema,
        JSON.parse(response.headers.get(compileHeaders.timing) ?? "null"),
      ),
  };
}
