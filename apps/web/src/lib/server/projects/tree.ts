import {
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { and, eq, inArray, isNull } from "drizzle-orm";
import * as v from "valibot";

import { lockOrganizationWallet } from "#lib/server/billing/ledger.ts";
import { accountForStorage } from "#lib/server/billing/storage.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import { project, projectNode } from "#lib/server/db/schema.ts";
import { sha256Hex } from "#lib/server/projects/access.ts";

export interface ProjectNodeRow {
  id: string;
  projectId: string;
  parentId: string | null;
  name: string;
  kind: "folder" | "text" | "binary";
  objectKey: string | null;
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

export async function readNodeText(
  sources: S3Client,
  objectKey: string | null,
): Promise<string> {
  if (!objectKey) return "";
  try {
    const { env } = await import("cloudflare:workers");
    const { Body } = await sources.send(
      new GetObjectCommand({ Bucket: env.SOURCES_BUCKET, Key: objectKey }),
    );
    return (await Body?.transformToString()) ?? "";
  } catch (error) {
    if (error instanceof NoSuchKey) return "";
    throw error;
  }
}

export async function readNodeBytes(
  sources: S3Client,
  objectKey: string | null,
): Promise<Uint8Array> {
  if (!objectKey) return new Uint8Array();
  try {
    const { env } = await import("cloudflare:workers");
    const { Body } = await sources.send(
      new GetObjectCommand({ Bucket: env.SOURCES_BUCKET, Key: objectKey }),
    );
    return (await Body?.transformToByteArray()) ?? new Uint8Array();
  } catch (error) {
    if (error instanceof NoSuchKey) return new Uint8Array();
    throw error;
  }
}

async function lockProjectStorage(db: Db | Transaction, projectId: string) {
  const [row] = await db
    .select({ organizationId: project.organizationId })
    .from(project)
    .where(eq(project.id, projectId));
  if (!row) return null;
  await lockOrganizationWallet(db, row.organizationId);
  const [active] = await db
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.id, projectId), isNull(project.deletedAt)));
  return active ? row.organizationId : null;
}

export async function saveNodeContent(
  db: Db | Transaction,
  sources: S3Client,
  projectId: string,
  nodeId: string,
  content: string | Uint8Array,
  contentType = "text/plain; charset=utf-8",
  opts: {
    expectedObjectKey?: string | null;
    onExternalWrite?: (nodeId: string, text: string) => Promise<void>;
  } = {},
): Promise<
  | { ok: true; objectKey: string; sizeBytes: number; updatedAt: Date }
  | { ok: false; status: number; error: string }
> {
  const bytes =
    typeof content === "string" ? new TextEncoder().encode(content) : content;
  const maxBytes =
    typeof content === "string" ? MAX_TEXT_FILE_BYTES : MAX_BINARY_FILE_BYTES;
  if (bytes.byteLength > maxBytes) {
    return { ok: false, status: 413, error: "File exceeds maximum size limit" };
  }

  const saved = await db.transaction(async (tx) => {
    const organizationId = await lockProjectStorage(tx, projectId);
    if (!organizationId)
      return { ok: false, status: 404, error: "Project not found" } as const;
    const [existing] = await tx
      .select()
      .from(projectNode)
      .where(
        and(
          eq(projectNode.id, nodeId),
          eq(projectNode.projectId, projectId),
          isNull(projectNode.deletedAt),
        ),
      )
      .limit(1);

    if (!existing) {
      return { ok: false, status: 404, error: "File not found" } as const;
    }
    if (existing.kind === "folder") {
      return {
        ok: false,
        status: 400,
        error: "Cannot write content to a folder",
      } as const;
    }
    if (
      opts.expectedObjectKey !== undefined &&
      existing.objectKey !== opts.expectedObjectKey
    ) {
      return {
        ok: false,
        status: 409,
        error: "File changed on server; reload and retry",
      } as const;
    }

    const storage = await accountForStorage(
      tx,
      organizationId,
      BigInt(bytes.byteLength) - existing.sizeBytes,
    );
    if (!storage.ok) return storage;

    const hash = await sha256Hex(bytes);
    const objectKey = `projects/${projectId}/sources/${hash}`;
    const { env } = await import("cloudflare:workers");
    await sources.send(
      new PutObjectCommand({
        Bucket: env.SOURCES_BUCKET,
        Key: objectKey,
        Body: bytes,
        ContentType: contentType,
      }),
    );

    const now = new Date();
    const [updated] = await tx
      .update(projectNode)
      .set({
        objectKey,
        sizeBytes: BigInt(bytes.byteLength),
        updatedAt: now,
      })
      .where(
        and(
          eq(projectNode.id, nodeId),
          eq(projectNode.projectId, projectId),
          isNull(projectNode.deletedAt),
          opts.expectedObjectKey === undefined
            ? undefined
            : opts.expectedObjectKey === null
              ? isNull(projectNode.objectKey)
              : eq(projectNode.objectKey, opts.expectedObjectKey),
        ),
      )
      .returning({ id: projectNode.id });

    if (!updated) {
      return {
        ok: false,
        status: 409,
        error: "File changed on server; reload and retry",
      } as const;
    }

    await tx
      .update(project)
      .set({ updatedAt: now })
      .where(eq(project.id, projectId));

    return {
      ok: true,
      kind: existing.kind,
      objectKey,
      sizeBytes: bytes.byteLength,
      updatedAt: now,
    } as const;
  });
  if (saved.ok && saved.kind === "text" && typeof content === "string") {
    await opts.onExternalWrite?.(nodeId, content);
  }
  return saved;
}

async function assertValidParentFolder(
  db: Db | Transaction,
  projectId: string,
  parentId: string | null,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  if (!parentId) return { ok: true };
  const [parent] = await db
    .select({ id: projectNode.id, kind: projectNode.kind })
    .from(projectNode)
    .where(
      and(
        eq(projectNode.id, parentId),
        eq(projectNode.projectId, projectId),
        isNull(projectNode.deletedAt),
      ),
    )
    .limit(1);
  if (!parent) {
    return { ok: false, status: 404, error: "Parent folder not found" };
  }
  if (parent.kind !== "folder") {
    return { ok: false, status: 400, error: "Parent must be a folder" };
  }
  return { ok: true };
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
      .returning();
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
    onExternalWrite?: (nodeId: string, text: string) => Promise<void>;
  },
): Promise<
  | {
      ok: true;
      node: typeof projectNode.$inferSelect;
      nodes: ProjectNodeWithPath[];
    }
  | { ok: false; status: number; error: string }
> {
  const name = sanitizeNodeName(input.name);
  if (!name) {
    return { ok: false, status: 400, error: "Invalid file or folder name" };
  }
  const kind = input.kind ?? "text";
  const parentId = input.parentId ?? null;

  const created = await db.transaction(async (tx) => {
    const organizationId = await lockProjectStorage(tx, projectId);
    if (!organizationId)
      return { ok: false, status: 404, error: "Project not found" } as const;
    const parentCheck = await assertValidParentFolder(tx, projectId, parentId);
    if (!parentCheck.ok) return parentCheck;

    let objectKey: string | null = null;
    let sizeBytes = 0n;
    if (kind !== "folder") {
      const rawContent = input.content ?? "";
      const bytes =
        typeof rawContent === "string"
          ? new TextEncoder().encode(rawContent)
          : rawContent;
      const maxBytes =
        kind === "text" ? MAX_TEXT_FILE_BYTES : MAX_BINARY_FILE_BYTES;
      if (bytes.byteLength > maxBytes) {
        return {
          ok: false,
          status: 413,
          error: "File exceeds maximum size limit",
        } as const;
      }
      sizeBytes = BigInt(bytes.byteLength);
      const storage = await accountForStorage(tx, organizationId, sizeBytes);
      if (!storage.ok) return storage;
      const hash = await sha256Hex(bytes);
      objectKey = `projects/${projectId}/sources/${hash}`;
      const { env } = await import("cloudflare:workers");
      await sources.send(
        new PutObjectCommand({
          Bucket: env.SOURCES_BUCKET,
          Key: objectKey,
          Body: bytes,
          ContentType:
            input.contentType ??
            (kind === "text"
              ? "text/plain; charset=utf-8"
              : "application/octet-stream"),
        }),
      );
    }

    const [node] = await tx
      .insert(projectNode)
      .values({
        projectId,
        parentId,
        name,
        kind,
        objectKey,
        sizeBytes,
      })
      .returning();

    await tx
      .update(project)
      .set({ updatedAt: new Date() })
      .where(eq(project.id, projectId));

    const nodes = await listProjectNodes(tx, projectId);
    return { ok: true, node, nodes } as const;
  });
  if (created.ok && kind === "text" && typeof input.content === "string") {
    await input.onExternalWrite?.(created.node.id, input.content);
  }
  return created;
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
    onExternalWrite?: (nodeId: string, text: string) => Promise<void>;
  } = {},
): Promise<
  | {
      ok: true;
      nodeId: string;
      path: string;
      objectKey: string;
      sizeBytes: number;
    }
  | { ok: false; status: number; error: string }
> {
  const normalized = normalizeRelativePath(rawPath);
  if (!normalized) {
    return { ok: false, status: 400, error: "Invalid file path" };
  }

  const kind = opts.kind ?? (typeof content === "string" ? "text" : "binary");
  const nodes = await listProjectNodes(db, projectId);
  const existing = nodes.find((n) => n.path === normalized);

  if (existing) {
    if (existing.kind === "folder") {
      return {
        ok: false,
        status: 400,
        error: `Cannot overwrite folder at ${normalized}`,
      };
    }
    if (opts.expectedObjectKey !== undefined && existing.kind !== kind) {
      return {
        ok: false,
        status: 409,
        error: "File type does not match current file",
      };
    }
    const saved = await saveNodeContent(
      db,
      sources,
      projectId,
      existing.id,
      content,
      opts.contentType ??
        (kind === "text"
          ? "text/plain; charset=utf-8"
          : "application/octet-stream"),
      {
        expectedObjectKey: opts.expectedObjectKey,
        onExternalWrite: opts.onExternalWrite,
      },
    );
    if (!saved.ok) return saved;
    return {
      ok: true,
      nodeId: existing.id,
      path: normalized,
      objectKey: saved.objectKey,
      sizeBytes: saved.sizeBytes,
    };
  }

  if (opts.expectedObjectKey !== undefined && opts.expectedObjectKey !== null) {
    return {
      ok: false,
      status: 409,
      error: "File changed on server; reload and retry",
    };
  }
  const parts = normalized.split("/");
  const name = parts.pop()!;
  const dirPath = parts.join("/");
  const parentId = await ensureFolderPath(db, projectId, dirPath);

  const created = await createProjectNode(db, sources, projectId, {
    name,
    kind,
    parentId,
    content,
    contentType: opts.contentType,
    onExternalWrite: opts.onExternalWrite,
  });
  if (!created.ok) return created;

  return {
    ok: true,
    nodeId: created.node.id,
    path: normalized,
    objectKey: created.node.objectKey ?? "",
    sizeBytes: Number(created.node.sizeBytes),
  };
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
): Promise<
  | { ok: true; nodes: ProjectNodeWithPath[] }
  | { ok: false; status: number; error: string }
> {
  const nodes = await listProjectNodes(db, projectId);
  const target = nodes.find((n) => n.id === nodeId);
  if (!target) {
    return { ok: false, status: 404, error: "File or folder not found" };
  }

  const updates: Partial<typeof projectNode.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (name !== undefined) {
    const safeName = sanitizeNodeName(name);
    if (!safeName) {
      return { ok: false, status: 400, error: "Invalid file or folder name" };
    }
    updates.name = safeName;
  }

  if (parentId !== undefined) {
    const parentCheck = await assertValidParentFolder(db, projectId, parentId);
    if (!parentCheck.ok) return parentCheck;

    // Prevent moving a folder into itself or any of its descendants.
    if (parentId !== null) {
      const byId = new Map(nodes.map((n) => [n.id, n]));
      let cursor: string | null = parentId;
      while (cursor) {
        if (cursor === nodeId) {
          return {
            ok: false,
            status: 400,
            error: "Cannot move a folder into itself or its descendant",
          };
        }
        cursor = byId.get(cursor)?.parentId ?? null;
      }
    }

    updates.parentId = parentId;
  }

  await db
    .update(projectNode)
    .set(updates)
    .where(
      and(eq(projectNode.id, nodeId), eq(projectNode.projectId, projectId)),
    );

  await db
    .update(project)
    .set({ updatedAt: new Date() })
    .where(eq(project.id, projectId));

  return { ok: true, nodes: await listProjectNodes(db, projectId) };
}

/**
 * Recursively soft-deletes a node and, if it is a folder, all of its active
 * descendants so children are never orphaned at the project root.
 */
export async function deleteProjectNode(
  db: Db | Transaction,
  projectId: string,
  nodeId: string,
): Promise<
  | { ok: true; deletedIds: string[]; nodes: ProjectNodeWithPath[] }
  | { ok: false; status: number; error: string }
> {
  return db.transaction(async (tx) => {
    const organizationId = await lockProjectStorage(tx, projectId);
    if (!organizationId)
      return { ok: false, status: 404, error: "Project not found" };
    const nodes = await listProjectNodes(tx, projectId);
    const target = nodes.find((n) => n.id === nodeId);
    if (!target) {
      return { ok: false, status: 404, error: "File or folder not found" };
    }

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

    await tx
      .update(project)
      .set({ updatedAt: now })
      .where(eq(project.id, projectId));

    return {
      ok: true,
      deletedIds: toDelete,
      nodes: await listProjectNodes(tx, projectId),
    };
  });
}

export async function deleteProjectFileByPath(
  db: Db | Transaction,
  projectId: string,
  rawPath: string,
): Promise<
  | { ok: true; deletedIds: string[]; nodes: ProjectNodeWithPath[] }
  | { ok: false; status: number; error: string }
> {
  const normalized = normalizeRelativePath(rawPath);
  if (!normalized) {
    return { ok: false, status: 400, error: "Invalid file path" };
  }
  const nodes = await listProjectNodes(db, projectId);
  const target = nodes.find((n) => n.path === normalized);
  if (!target) {
    return { ok: false, status: 404, error: `File not found: ${normalized}` };
  }
  return deleteProjectNode(db, projectId, target.id);
}

export async function searchProjectFiles(
  db: Db,
  sources: S3Client,
  projectId: string,
  opts: { query: string; prefix: string; signal?: AbortSignal },
) {
  const needle = opts.query.toLowerCase();
  const files = (await listProjectNodes(db, projectId)).filter(
    (file) => file.kind === "text" && file.path.startsWith(opts.prefix),
  );
  const matches = [];
  for (const file of files.slice(0, 50)) {
    opts.signal?.throwIfAborted();
    const text = (await readNodeText(sources, file.objectKey)).slice(
      0,
      200_000,
    );
    const index = text.toLowerCase().indexOf(needle);
    if (index !== -1)
      matches.push({
        path: file.path,
        line: text.slice(0, index).split("\n").length,
        excerpt: text.slice(Math.max(0, index - 80), index + 160),
      });
    if (matches.length >= 12) break;
  }
  return { matches, truncated: files.length > 50 || matches.length === 12 };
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
