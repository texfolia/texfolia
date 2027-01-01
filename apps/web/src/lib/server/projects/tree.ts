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
import {
  discardObjects,
  expectUploads,
  keepUploads,
  projectPrefix,
} from "#lib/server/projects/garbage.ts";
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

/** The compiler refuses projects of this size, so no file may reach it. */
export const MAX_PROJECT_BYTES = 10 * 1024 * 1024; // 10 MiB
/** Repositories hold larger files. A build says that they are too large. */
const MAX_GIT_BINARY_BYTES = 25 * 1024 * 1024; // 25 MiB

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

/** Finds text files by id, without reading the rest of the tree. */
export function findTextNodes(
  db: Db | Transaction,
  projectId: string,
  nodeIds: string[],
) {
  return db
    .select({
      id: projectNode.id,
      objectKey: projectNode.objectKey,
      draft: projectNode.draft,
    })
    .from(projectNode)
    .where(
      and(
        inArray(projectNode.id, nodeIds),
        eq(projectNode.projectId, projectId),
        eq(projectNode.kind, "text"),
        isNull(projectNode.deletedAt),
      ),
    );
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

interface SourceObject {
  objectKey: string;
  sizeBytes: number;
  content: string | Uint8Array;
  contentType: string;
}

/** Works out where a file is stored: objects are named by their content. */
async function sourceObject(
  projectId: string,
  kind: "text" | "binary",
  content: string | Uint8Array,
  {
    name = "The file",
    contentType = defaultContentType[kind],
    fromGit = false,
  }: { name?: string; contentType?: string; fromGit?: boolean },
): Promise<SourceObject> {
  const bytes =
    typeof content === "string" ? new TextEncoder().encode(content) : content;
  if (fromGit && kind === "binary") {
    if (bytes.byteLength > MAX_GIT_BINARY_BYTES)
      throw new RequestError(
        413,
        `${name} is too large. Files from Git can be at most 25 MiB.`,
      );
  } else if (bytes.byteLength >= MAX_PROJECT_BYTES)
    throw new RequestError(
      413,
      `${name} is too large. A project must be smaller than 10 MiB to compile.`,
    );
  const objectKey = `${projectPrefix(projectId)}sources/${await sha256Hex(bytes)}`;
  // The encoded bytes are not kept, since a Worker has little memory.
  return { objectKey, sizeBytes: bytes.byteLength, content, contentType };
}

async function putObject(
  sources: S3Client,
  { objectKey, content, contentType }: SourceObject,
) {
  const { env } = await import("cloudflare:workers");
  await sources.send(
    new PutObjectCommand({
      Bucket: env.SOURCES_BUCKET,
      Key: objectKey,
      Body: content,
      ContentType: contentType,
    }),
  );
}

/** Runs a storage request for each item. A Worker has six open at a time. */
export async function eachStored<T>(
  items: Iterable<T>,
  send: (item: T) => Promise<unknown>,
) {
  // A failed request ends the generator, so that no other one starts.
  const queue = (function* () {
    yield* items;
  })();
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (const item of queue) await send(item);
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
    fromGit?: boolean;
  } = {},
): Promise<string> {
  const object = await sourceObject(
    projectId,
    typeof content === "string" ? "text" : "binary",
    content,
    opts,
  );
  const { objectKey } = object;
  const sizeBytes = BigInt(object.sizeBytes);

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

function requireFolder(nodes: ProjectNodeWithPath[], folderId: string) {
  const folder = nodes.find(({ id }) => id === folderId);
  if (!folder) throw new RequestError(404, "Parent folder not found");
  if (folder.kind !== "folder")
    throw new RequestError(400, "Parent must be a folder");
  return folder;
}

const touchProject = (db: Db | Transaction, projectId: string) =>
  db
    .update(project)
    .set({ updatedAt: new Date() })
    .where(eq(project.id, projectId));

/** A file or folder to add, by its path. */
export type ProjectFile =
  | {
      path: string;
      content: string | Uint8Array;
      kind?: "text" | "binary";
      contentType?: string;
    }
  | { path: string; kind: "folder" };

/** A file or folder whose content is stored. */
type StoredNode = Pick<
  ProjectNodeWithPath,
  "path" | "kind" | "objectKey" | "sizeBytes"
>;

/** Checks files before any of them is stored, and works out where they go. */
export async function prepareFiles(
  projectId: string,
  files: ProjectFile[],
  { fromGit }: { fromGit?: boolean } = {},
) {
  const nodes: StoredNode[] = [];
  const objects = new Map<string, SourceObject>();
  for (const file of files) {
    const path = normalizeRelativePath(file.path);
    if (!path)
      throw new RequestError(400, `“${file.path}” is not a valid file path.`);
    if (file.kind === "folder") {
      nodes.push({ path, kind: file.kind, objectKey: null, sizeBytes: 0 });
      continue;
    }
    const { content, contentType } = file;
    const kind = file.kind ?? (typeof content === "string" ? "text" : "binary");
    const object = await sourceObject(projectId, kind, content, {
      name: `“${path}”`,
      contentType,
      fromGit,
    });
    const { objectKey, sizeBytes } = object;
    objects.set(objectKey, object);
    nodes.push({ path, kind, objectKey, sizeBytes });
  }
  return { nodes, objects };
}

export const uploadObjects = (
  sources: S3Client,
  objects: Map<string, SourceObject>,
) => eachStored(objects.values(), (object) => putObject(sources, object));

// PostgreSQL takes at most 65,535 parameters in one statement.
const ROWS_PER_INSERT = 5000;

/**
 * Adds stored files below a folder, along with the folders on their paths. Call
 * it in the transaction that holds the wallet lock. Returns the IDs by path.
 */
export async function insertNodes(
  tx: Transaction,
  { id: projectId, organizationId }: { id: string; organizationId: string },
  added: StoredNode[],
  parentId: string | null = null,
) {
  const bytes = added.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0);
  await accountForStorage(tx, organizationId, BigInt(bytes));

  const existing = await listProjectNodes(tx, projectId);
  const base = parentId ? `${requireFolder(existing, parentId).path}/` : "";
  const folders = new Map(
    existing.flatMap(({ id, kind, path }) =>
      kind === "folder" && path.startsWith(base)
        ? [[path.slice(base.length), id] as const]
        : [],
    ),
  );
  const rows: (typeof projectNode.$inferInsert)[] = [];
  const add = ({ path, kind, objectKey, sizeBytes }: StoredNode) => {
    const at = path.lastIndexOf("/");
    const row = {
      id: crypto.randomUUID() as string,
      projectId,
      parentId: at === -1 ? parentId : folderAt(path.slice(0, at)),
      name: path.slice(at + 1),
      kind,
      objectKey,
      sizeBytes: BigInt(sizeBytes),
    };
    rows.push(row);
    return row.id;
  };
  const folderAt = (path: string): string => {
    const id =
      folders.get(path) ??
      add({ path, kind: "folder", objectKey: null, sizeBytes: 0 });
    folders.set(path, id);
    return id;
  };
  const ids = new Map(
    added.map((node) => [
      node.path,
      node.kind === "folder" ? folderAt(node.path) : add(node),
    ]),
  );
  for (let from = 0; from < rows.length; from += ROWS_PER_INSERT)
    await tx
      .insert(projectNode)
      .values(rows.slice(from, from + ROWS_PER_INSERT))
      .catch(refuseTakenName);
  await touchProject(tx, projectId);
  return ids;
}

interface AddOptions {
  /** The folder that the paths start from. */
  parentId?: string | null;
  /** The files come from a repository, which may hold larger ones. */
  fromGit?: boolean;
}

/**
 * Adds files to a project, all of them or none. They are uploaded before the
 * wallet lock is taken, so that nobody else waits for storage. Returns the IDs
 * by path.
 */
export async function addProjectFiles(
  db: Db,
  sources: S3Client,
  projectId: string,
  files: ProjectFile[],
  { parentId = null, fromGit }: AddOptions = {},
) {
  const [owner] = await db
    .select({ organizationId: project.organizationId })
    .from(project)
    .where(and(eq(project.id, projectId), isNull(project.deletedAt)));
  if (!owner) throw new RequestError(404, "Project not found");
  const { nodes, objects } = await prepareFiles(projectId, files, { fromGit });
  const keys = [...objects.keys()];
  await expectUploads(db, { ...owner, projectId, keys });
  await uploadObjects(sources, objects);
  return db.transaction(async (tx) => {
    const organizationId = await lockProjectStorage(tx, projectId);
    await keepUploads(tx, projectId, keys);
    return insertNodes(tx, { id: projectId, organizationId }, nodes, parentId);
  });
}

/** Finds a folder by its path, or creates it. The root has no ID. */
export async function ensureFolderPath(
  db: Db | Transaction,
  projectId: string,
  path: string,
) {
  if (!path) return null;
  return db.transaction(async (tx) => {
    const organizationId = await lockProjectStorage(tx, projectId);
    const ids = await insertNodes(tx, { id: projectId, organizationId }, [
      { path, kind: "folder", objectKey: null, sizeBytes: 0 },
    ]);
    return ids.get(path)!;
  });
}

export const createNodeSchema = v.object({
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(255)),
  kind: v.optional(v.picklist(["folder", "text", "binary"]), "text"),
  parentId: v.optional(v.nullable(v.pipe(v.string(), v.uuid())), null),
  content: v.optional(v.string(), ""),
});

/** Creates one file or folder. Returns its ID. */
export async function createProjectNode(
  db: Db,
  sources: S3Client,
  projectId: string,
  {
    name: wanted,
    kind = "text",
    parentId = null,
    content = "",
  }: Partial<v.InferOutput<typeof createNodeSchema>> & { name: string },
) {
  const name = sanitizeNodeName(wanted);
  if (!name) throw new RequestError(400, "Invalid file or folder name");
  if (kind !== "folder") {
    const file = { path: name, kind, content };
    const ids = await addProjectFiles(db, sources, projectId, [file], {
      parentId,
    });
    return ids.get(name)!;
  }
  return db.transaction(async (tx) => {
    await lockProjectStorage(tx, projectId);
    if (parentId)
      requireFolder(await listProjectNodes(tx, projectId), parentId);
    const [folder] = await tx
      .insert(projectNode)
      .values({ projectId, parentId, name, kind, sizeBytes: 0n })
      .returning({ id: projectNode.id })
      .catch(refuseTakenName);
    await touchProject(tx, projectId);
    return folder!.id;
  });
}

/** Writes a file that Git checked out. */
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
      { contentType, expectedObjectKey, fromGit: true },
    );
    return { nodeId: existing.id, path, objectKey };
  }

  if (expectedObjectKey != null)
    throw new RequestError(409, "File changed on server; reload and retry");
  const { nodes, objects } = await prepareFiles(
    projectId,
    [{ path, kind, content, contentType }],
    { fromGit: true },
  );
  return db.transaction(async (tx) => {
    const organizationId = await lockProjectStorage(tx, projectId);
    await uploadObjects(sources, objects);
    const ids = await insertNodes(tx, { id: projectId, organizationId }, nodes);
    return { nodeId: ids.get(path)!, path, objectKey: nodes[0]!.objectKey! };
  });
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
    if (parentId) requireFolder(nodes, parentId);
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
  await touchProject(db, projectId);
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
