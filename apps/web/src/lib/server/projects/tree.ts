import {
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { and, eq, inArray, isNull } from "drizzle-orm";
import * as v from "valibot";

import { RequestError } from "#lib/request-error.ts";
import { lockOrganizationWallet } from "#lib/server/billing/ledger.ts";
import { accountForStorage } from "#lib/server/billing/storage.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import { project, projectNode } from "#lib/server/db/schema.ts";
import { sha256Hex } from "#lib/server/projects/access.ts";
import { discardObjects } from "#lib/server/projects/garbage.ts";
import { refuseTakenName } from "#lib/server/projects/names.ts";

export interface ProjectNodeRow {
  id: string;
  projectId: string;
  parentId: string | null;
  name: string;
  kind: "folder" | "text" | "binary";
  objectKey: string | null;
  /** The live document has edits that `objectKey` does not hold yet. */
  draft: boolean;
  sizeBytes: bigint;
  updatedAt: Date;
}

export interface ProjectNodeWithPath extends Omit<
  ProjectNodeRow,
  "sizeBytes" | "updatedAt"
> {
  path: string;
  sizeBytes: number;
  updatedAt: string;
}

export const MAX_TEXT_FILE_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_BINARY_FILE_BYTES = 25 * 1024 * 1024; // 25 MiB

export function sanitizeNodeName(raw: string): string | null {
  const name = raw.trim();
  if (!name || name === "." || name === "..") return null;
  if (name.includes("/") || name.includes("\\") || name.includes("\0")) {
    return null;
  }
  if (name.length > 255) return null;
  return name;
}

export function normalizeRelativePath(raw: string): string | null {
  const cleaned = raw.replace(/\\/g, "/").replace(/^\/+/, "").trim();
  if (!cleaned) return null;
  const parts = cleaned.split("/");
  const safeParts: string[] = [];
  for (const part of parts) {
    const safe = sanitizeNodeName(part);
    if (!safe) return null;
    safeParts.push(safe);
  }
  return safeParts.join("/");
}

export function buildNodePaths(nodes: ProjectNodeRow[]): ProjectNodeWithPath[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const pathCache = new Map<string, string>();

  function pathOf(node: ProjectNodeRow, seen = new Set<string>()): string {
    const cached = pathCache.get(node.id);
    if (cached) return cached;
    if (seen.has(node.id)) return node.name;
    seen.add(node.id);
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    const full = parent ? `${pathOf(parent, seen)}/${node.name}` : node.name;
    pathCache.set(node.id, full);
    return full;
  }

  return nodes
    .map((node) => ({
      id: node.id,
      projectId: node.projectId,
      parentId: node.parentId,
      name: node.name,
      kind: node.kind,
      objectKey: node.objectKey,
      draft: node.draft,
      sizeBytes: Number(node.sizeBytes),
      updatedAt: node.updatedAt.toISOString(),
      path: pathOf(node),
    }))
    .sort((a, b) => {
      if (a.kind === "folder" && b.kind !== "folder") return -1;
      if (a.kind !== "folder" && b.kind === "folder") return 1;
      return a.path.localeCompare(b.path);
    });
}

export function pickMainFile(
  nodes: ProjectNodeWithPath[],
  configured?: string | null,
): ProjectNodeWithPath | undefined {
  const textFiles = nodes.filter((n) => n.kind === "text");
  if (configured) {
    const exact = textFiles.find((n) => n.path === configured);
    if (exact) return exact;
  }
  return (
    textFiles.find((n) => n.path === "main.tex") ??
    textFiles.find((n) => n.path.endsWith(".tex")) ??
    textFiles[0]
  );
}

export async function listProjectNodes(
  db: Db | Transaction,
  projectId: string,
): Promise<ProjectNodeWithPath[]> {
  const rows = await db
    .select()
    .from(projectNode)
    .where(
      and(eq(projectNode.projectId, projectId), isNull(projectNode.deletedAt)),
    );
  return buildNodePaths(rows);
}

/** A file points at a source object that storage does not have. */
export class MissingSourceObject extends Error {
  constructor(readonly objectKey: string) {
    super(`Stored source is missing: ${objectKey}`);
  }
}

async function readObject(sources: S3Client, objectKey: string) {
  const { env } = await import("cloudflare:workers");
  try {
    const { Body } = await sources.send(
      new GetObjectCommand({ Bucket: env.SOURCES_BUCKET, Key: objectKey }),
    );
    if (!Body) throw new MissingSourceObject(objectKey);
    return Body;
  } catch (error) {
    if (error instanceof NoSuchKey) throw new MissingSourceObject(objectKey);
    throw error;
  }
}

/** A text file without an object was created empty and never written. */
export async function readNodeText(
  sources: S3Client,
  objectKey: string | null,
): Promise<string> {
  if (!objectKey) return "";
  return (await readObject(sources, objectKey)).transformToString();
}

export async function readNodeBytes(
  sources: S3Client,
  objectKey: string | null,
): Promise<Uint8Array> {
  if (!objectKey) return new Uint8Array();
  return (await readObject(sources, objectKey)).transformToByteArray();
}

/** Takes the wallet lock that every change to a project's files needs. */
export async function lockProjectStorage(
  db: Db | Transaction,
  projectId: string,
) {
  const [row] = await db
    .select({ organizationId: project.organizationId })
    .from(project)
    .where(eq(project.id, projectId));
  if (row) await lockOrganizationWallet(db, row.organizationId);
  const [active] = await db
    .select({ organizationId: project.organizationId })
    .from(project)
    .where(and(eq(project.id, projectId), isNull(project.deletedAt)));
  if (!active) throw new RequestError(404, "Project not found");
  return active.organizationId;
}

const defaultContentType = {
  text: "text/plain; charset=utf-8",
  binary: "application/octet-stream",
};

/** Works out where a file is stored: objects are named by their content. */
async function sourceObject(
  projectId: string,
  kind: "text" | "binary",
  content: string | Uint8Array,
  contentType = defaultContentType[kind],
) {
  const bytes =
    typeof content === "string" ? new TextEncoder().encode(content) : content;
  const maxBytes =
    kind === "text" ? MAX_TEXT_FILE_BYTES : MAX_BINARY_FILE_BYTES;
  if (bytes.byteLength > maxBytes)
    throw new RequestError(413, "File exceeds maximum size limit");
  const objectKey = `projects/${projectId}/sources/${await sha256Hex(bytes)}`;
  return { objectKey, bytes, contentType };
}

async function putObject(
  sources: S3Client,
  { objectKey, bytes, contentType }: Awaited<ReturnType<typeof sourceObject>>,
) {
  const { env } = await import("cloudflare:workers");
  await sources.send(
    new PutObjectCommand({
      Bucket: env.SOURCES_BUCKET,
      Key: objectKey,
      Body: bytes,
      ContentType: contentType,
    }),
  );
}

/** Replaces what a file holds. Returns the key of its new object. */
export async function saveNodeContent(
  db: Db | Transaction,
  sources: S3Client,
  projectId: string,
  nodeId: string,
  content: string | Uint8Array,
  opts: {
    contentType?: string;
    expectedObjectKey?: string | null;
    /** The content is the live text, so nothing is left to store. */
    storesDraft?: boolean;
  } = {},
): Promise<string> {
  const object = await sourceObject(
    projectId,
    typeof content === "string" ? "text" : "binary",
    content,
    opts.contentType,
  );
  const { objectKey } = object;
  const sizeBytes = BigInt(object.bytes.byteLength);

  return db.transaction(async (tx) => {
    const organizationId = await lockProjectStorage(tx, projectId);
    const [existing] = await tx
      .select()
      .from(projectNode)
      .where(
        and(
          eq(projectNode.id, nodeId),
          eq(projectNode.projectId, projectId),
          isNull(projectNode.deletedAt),
        ),
      );
    if (!existing) throw new RequestError(404, "File not found");
    if (existing.kind === "folder")
      throw new RequestError(400, "Cannot write content to a folder");
    if (
      opts.expectedObjectKey !== undefined &&
      existing.objectKey !== opts.expectedObjectKey
    )
      throw new RequestError(409, "File changed on server; reload and retry");

    await accountForStorage(tx, organizationId, sizeBytes - existing.sizeBytes);
    if (objectKey !== existing.objectKey) {
      await putObject(sources, object);
      await discardObjects(tx, {
        organizationId,
        projectId,
        bucket: "sources",
        keys: [existing.objectKey],
      });
    }

    const updatedAt = new Date();
    await tx
      .update(projectNode)
      .set({
        objectKey,
        ...(opts.storesDraft ? { draft: false } : {}),
        sizeBytes,
        updatedAt,
      })
      .where(eq(projectNode.id, nodeId));
    await tx
      .update(project)
      .set({ updatedAt })
      .where(eq(project.id, projectId));
    return objectKey;
  });
}

async function requireParentFolder(
  db: Db | Transaction,
  projectId: string,
  parentId: string | null,
) {
  if (!parentId) return;
  const [parent] = await db
    .select({ kind: projectNode.kind })
    .from(projectNode)
    .where(
      and(
        eq(projectNode.id, parentId),
        eq(projectNode.projectId, projectId),
        isNull(projectNode.deletedAt),
      ),
    );
  if (!parent) throw new RequestError(404, "Parent folder not found");
  if (parent.kind !== "folder")
    throw new RequestError(400, "Parent must be a folder");
}

export async function ensureFolderPath(
  db: Db | Transaction,
  projectId: string,
  dirPath: string,
): Promise<string | null> {
  if (!dirPath) return null;
  const normalized = normalizeRelativePath(dirPath);
  if (!normalized) return null;

  const existing = await listProjectNodes(db, projectId);
  const folderIdByPath = new Map<string, string>();
  for (const node of existing) {
    if (node.kind === "folder") folderIdByPath.set(node.path, node.id);
  }

  const parts = normalized.split("/");
  let parentId: string | null = null;
  let currentPath = "";

  for (const part of parts) {
    currentPath = currentPath ? `${currentPath}/${part}` : part;
    const found = folderIdByPath.get(currentPath);
    if (found) {
      parentId = found;
      continue;
    }
    const [created]: (typeof projectNode.$inferSelect)[] = await db
      .insert(projectNode)
      .values({
        projectId,
        parentId,
        name: part,
        kind: "folder",
        objectKey: null,
        sizeBytes: 0n,
      })
      .returning()
      .catch(refuseTakenName);
    folderIdByPath.set(currentPath, created.id);
    parentId = created.id;
  }

  return parentId;
}

export const createNodeSchema = v.object({
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(255)),
  kind: v.optional(v.picklist(["folder", "text", "binary"]), "text"),
  parentId: v.optional(v.nullable(v.pipe(v.string(), v.uuid())), null),
  content: v.optional(v.string(), ""),
});

export async function createProjectNode(
  db: Db | Transaction,
  sources: S3Client,
  projectId: string,
  input: {
    name: string;
    kind?: "folder" | "text" | "binary";
    parentId?: string | null;
    content?: string | Uint8Array;
    contentType?: string;
  },
): Promise<{ id: string; objectKey: string | null }> {
  const name = sanitizeNodeName(input.name);
  if (!name) throw new RequestError(400, "Invalid file or folder name");
  const { kind = "text", parentId = null, content = "", contentType } = input;
  const object =
    kind === "folder"
      ? null
      : await sourceObject(projectId, kind, content, contentType);
  const sizeBytes = BigInt(object?.bytes.byteLength ?? 0);

  return db.transaction(async (tx) => {
    const organizationId = await lockProjectStorage(tx, projectId);
    await requireParentFolder(tx, projectId, parentId);
    if (object) {
      await accountForStorage(tx, organizationId, sizeBytes);
      await putObject(sources, object);
    }
    const [node] = await tx
      .insert(projectNode)
      .values({
        projectId,
        parentId,
        name,
        kind,
        objectKey: object?.objectKey,
        sizeBytes,
      })
      .returning({ id: projectNode.id, objectKey: projectNode.objectKey })
      .catch(refuseTakenName);
    await tx
      .update(project)
      .set({ updatedAt: new Date() })
      .where(eq(project.id, projectId));
    return node!;
  });
}

export async function writeProjectFileByPath(
  db: Db | Transaction,
  sources: S3Client,
  projectId: string,
  rawPath: string,
  content: string | Uint8Array,
  opts: {
    kind?: "text" | "binary";
    contentType?: string;
    expectedObjectKey?: string | null;
  } = {},
): Promise<{ nodeId: string; path: string; objectKey: string }> {
  const path = normalizeRelativePath(rawPath);
  if (!path) throw new RequestError(400, "Invalid file path");
  const kind = opts.kind ?? (typeof content === "string" ? "text" : "binary");
  const { contentType, expectedObjectKey } = opts;
  const existing = (await listProjectNodes(db, projectId)).find(
    (node) => node.path === path,
  );

  if (existing) {
    if (existing.kind === "folder")
      throw new RequestError(400, `Cannot overwrite folder at ${path}`);
    if (expectedObjectKey !== undefined && existing.kind !== kind)
      throw new RequestError(409, "File type does not match current file");
    const objectKey = await saveNodeContent(
      db,
      sources,
      projectId,
      existing.id,
      content,
      { contentType, expectedObjectKey },
    );
    return { nodeId: existing.id, path, objectKey };
  }

  if (expectedObjectKey != null)
    throw new RequestError(409, "File changed on server; reload and retry");
  const folders = path.split("/");
  const name = folders.pop()!;
  const created = await createProjectNode(db, sources, projectId, {
    name,
    kind,
    parentId: await ensureFolderPath(db, projectId, folders.join("/")),
    content,
    contentType,
  });
  return { nodeId: created.id, path, objectKey: created.objectKey! };
}

export const renameMoveNodeSchema = v.object({
  nodeId: v.pipe(v.string(), v.uuid()),
  name: v.optional(
    v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(255)),
  ),
  parentId: v.optional(v.nullable(v.pipe(v.string(), v.uuid()))),
});

export async function renameOrMoveProjectNode(
  db: Db | Transaction,
  projectId: string,
  { nodeId, name, parentId }: v.InferOutput<typeof renameMoveNodeSchema>,
) {
  const nodes = await listProjectNodes(db, projectId);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  if (!byId.has(nodeId))
    throw new RequestError(404, "File or folder not found");

  const updates: Partial<typeof projectNode.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (name !== undefined) {
    const safeName = sanitizeNodeName(name);
    if (!safeName) throw new RequestError(400, "Invalid file or folder name");
    updates.name = safeName;
  }
  if (parentId !== undefined) {
    await requireParentFolder(db, projectId, parentId);
    for (let id = parentId; id; id = byId.get(id)?.parentId ?? null)
      if (id === nodeId)
        throw new RequestError(
          400,
          "Cannot move a folder into itself or its descendant",
        );
    updates.parentId = parentId;
  }

  await db
    .update(projectNode)
    .set(updates)
    .where(
      and(eq(projectNode.id, nodeId), eq(projectNode.projectId, projectId)),
    )
    .catch(refuseTakenName);
  await db
    .update(project)
    .set({ updatedAt: new Date() })
    .where(eq(project.id, projectId));
}

/**
 * Recursively soft-deletes a node and, if it is a folder, all of its active
 * descendants so children are never orphaned at the project root.
 */
export async function deleteProjectNode(
  db: Db | Transaction,
  projectId: string,
  nodeId: string,
) {
  await db.transaction(async (tx) => {
    const organizationId = await lockProjectStorage(tx, projectId);
    const nodes = await listProjectNodes(tx, projectId);
    if (!nodes.some((node) => node.id === nodeId))
      throw new RequestError(404, "File or folder not found");

    const childrenByParent = new Map<string, string[]>();
    for (const node of nodes) {
      if (!node.parentId) continue;
      const list = childrenByParent.get(node.parentId) ?? [];
      list.push(node.id);
      childrenByParent.set(node.parentId, list);
    }

    const toDelete: string[] = [];
    const queue = [nodeId];
    while (queue.length > 0) {
      const id = queue.shift()!;
      toDelete.push(id);
      const kids = childrenByParent.get(id);
      if (kids) queue.push(...kids);
    }

    const deleted = new Set(toDelete);
    const removedBytes = nodes.reduce(
      (sum, node) =>
        deleted.has(node.id) ? sum + BigInt(node.sizeBytes) : sum,
      0n,
    );
    await accountForStorage(tx, organizationId, -removedBytes);
    const now = new Date();
    await tx
      .update(projectNode)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(
          eq(projectNode.projectId, projectId),
          inArray(projectNode.id, toDelete),
        ),
      );

    await discardObjects(tx, {
      organizationId,
      projectId,
      bucket: "sources",
      keys: nodes.flatMap((node) =>
        deleted.has(node.id) ? [node.objectKey] : [],
      ),
    });
    await discardObjects(tx, {
      organizationId,
      projectId,
      bucket: "documents",
      keys: nodes.flatMap(({ id, kind }) =>
        deleted.has(id) && kind === "text" ? [id] : [],
      ),
    });

    await tx
      .update(project)
      .set({ updatedAt: now })
      .where(eq(project.id, projectId));
  });
}

export function projectAgentFiles(nodes: ProjectNodeWithPath[]) {
  const instructions: string[] = [];
  const skills: { name: string; path: string }[] = [];
  for (const node of nodes) {
    if (node.kind !== "text") continue;
    if (node.name === "AGENTS.md") instructions.push(node.path);
    const skill = /^\.agents\/skills\/([^/]+)\/SKILL\.md$/.exec(node.path);
    if (skill?.[1]) skills.push({ name: skill[1], path: node.path });
  }
  return { instructions, skills };
}
