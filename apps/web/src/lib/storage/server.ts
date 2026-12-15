import { and, eq, gt, inArray, isNull, lte, sql } from "drizzle-orm";

import type { Db } from "~/db";
import { projectNode, sourceCleanupQueue } from "~/db/schema";
import { projectPlan } from "~/features/billing/entitlements";
import { sourceLimitMessage } from "~/features/billing/plan-limit-messages";
import { plans, type ProductPlan } from "~/features/billing/plans";
import {
  maxProjectFiles,
  projectFileLimitMessage,
} from "~/features/projects/path-policy";
import { mapLimit } from "~/lib/map-limit";

import { decodeSource, hashSource, sourceHashFromKey } from "./index";

export type SourceBucket = Pick<R2Bucket, "get" | "put" | "list" | "delete">;

export type SourceTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

function sourcePrefix(projectId: string) {
  return `projects/${projectId}/sources/`;
}

// Copies a stored source into another project, checking that it is intact. A
// null `from` stands for an empty file.
export async function copySource({
  db,
  bucket,
  from,
  projectId,
  sizeBytes,
}: SourceStore & {
  from: string | null;
  projectId: string;
  sizeBytes: number;
}) {
  const { bytes, hash } = await readSavedSource(bucket, from, sizeBytes);
  const objectKey = `${sourcePrefix(projectId)}${crypto.randomUUID()}-${hash}`;
  await storeSource({ db, bucket }, { projectId, objectKey, bytes });
  return objectKey;
}

export async function readSavedSource(
  bucket: Pick<SourceBucket, "get">,
  from: string | null,
  sizeBytes: number,
) {
  const object = from ? await bucket.get(from) : null;
  if (from && !object) throw new Error("Source is missing from storage");
  const bytes = object
    ? new Uint8Array(await object.arrayBuffer())
    : new Uint8Array();
  const hash = await hashSource(bytes);
  const expectedHash = from ? sourceHashFromKey(from) : null;
  if (bytes.byteLength !== sizeBytes || (from && expectedHash !== hash))
    throw new Error("Source integrity check failed");
  return { bytes, hash };
}

// One source, hashed and checked, ready for `commitSources`. A stored one is in
// the bucket already.
export type SourceUpload = {
  objectKey: string;
  sizeBytes: bigint;
  bytes: Uint8Array<ArrayBuffer> | (() => Promise<Uint8Array<ArrayBuffer>>);
  stored?: boolean;
};

const sourceOptions = {
  httpMetadata: { contentType: "application/octet-stream" },
};

// Prepares bytes the caller already has. Bytes of a text file must be UTF-8.
// Every upload gets a unique UUID prefix so retired keys are never reused.
export async function prepareSourceBytes(
  projectId: string,
  bytes: Uint8Array<ArrayBuffer>,
) {
  return {
    objectKey: `${sourcePrefix(projectId)}${crypto.randomUUID()}-${await hashSource(bytes)}`,
    sizeBytes: BigInt(bytes.byteLength),
    bytes,
  };
}

export type SourceStore = {
  db: Pick<Db, "insert">;
  bucket: Pick<SourceBucket, "get" | "put">;
};

// Stores one source ahead of the transaction that points a node at it. The key
// is queued for collection first, so an object whose transaction rolls back or
// never runs, even when the Worker dies, is deleted once it has aged; one a live
// node references by then is kept.
export async function storeSource(
  { db, bucket }: SourceStore,
  {
    projectId,
    objectKey,
    bytes,
  }: { projectId: string; objectKey: string; bytes: Uint8Array<ArrayBuffer> },
) {
  await retireSources(db, projectId, [objectKey]);
  await bucket.put(objectKey, bytes, sourceOptions);
}

// Prepares base64 content from a request.
export async function prepareSource(
  projectId: string,
  { content, kind }: { content: string; kind: "text" | "binary" },
) {
  const bytes = decodeSource(content);
  const upload = await prepareSourceBytes(projectId, bytes);
  if (kind === "text")
    new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  return upload;
}

export function checkSourceFileSize(
  plan: ProductPlan,
  bytes: bigint,
  previous = 0n,
) {
  if (bytes > previous && bytes > BigInt(plans[plan].limits.sourceFileBytes))
    throw new Error(sourceLimitMessage(plan, "file"));
}

export function checkSourceProjectSize(
  plan: ProductPlan,
  bytes: bigint,
  previous = 0n,
) {
  if (bytes > previous && bytes > BigInt(plans[plan].limits.sourceProjectBytes))
    throw new Error(sourceLimitMessage(plan, "project"));
}

/**
 * Refuses a change that leaves a project with more than maxProjectFiles
 * files. Like the size checks, a project already over the limit may keep or
 * lower its count, so nothing that exists becomes uneditable.
 */
export function checkProjectFileCount(files: number, previous = 0) {
  if (files > previous && files > maxProjectFiles)
    throw new Error(projectFileLimitMessage);
}

/** The locked project row a quota check reads its owner from. */
export type QuotaProject = {
  id: string;
  ownerId: string | null;
  organizationId: string | null;
};

// Callers that write hold the project lock, which serializes quotas, and pass
// the locked row so the check needs no second read of it. Every plan allows at
// least the Free limits, so a change within them skips the subscription query.
export async function checkProjectQuota(
  tx: Pick<SourceTransaction, "select" | "query">,
  owner: QuotaProject,
  change: { previousSize: bigint; sizeBytes: bigint },
) {
  if (change.sizeBytes <= change.previousSize) return;
  const [usage] = await tx
    .select({ bytes: sql<string>`coalesce(sum(${projectNode.sizeBytes}), 0)` })
    .from(projectNode)
    .where(
      and(eq(projectNode.projectId, owner.id), isNull(projectNode.deletedAt)),
    );
  const total =
    BigInt(usage?.bytes ?? 0) - change.previousSize + change.sizeBytes;
  if (
    change.sizeBytes <= BigInt(plans.free.limits.sourceFileBytes) &&
    total <= BigInt(plans.free.limits.sourceProjectBytes)
  )
    return;
  const plan = await projectPlan(tx, owner);
  checkSourceFileSize(plan, change.sizeBytes, change.previousSize);
  checkSourceProjectSize(plan, total);
}

/** How many source objects one operation reads or writes at once. */
export const sourceConcurrency = 6;
/** How many source bytes one operation holds for those reads or writes. */
export const sourceBytesInFlight = 16 * 1024 * 1024;

// Uploads sources to unique per-upload keys, then runs `run` in a transaction
// that points nodes at them. Because keys are unique, collection can never race
// with an upload; `storeSource` queues each one, so uploads the transaction does
// not keep are collected.
export async function commitSources<T>({
  db,
  bucket,
  projectId,
  uploads,
  run,
}: {
  db: Db;
  bucket: SourceBucket;
  projectId: string;
  uploads: readonly SourceUpload[];
  run: (tx: SourceTransaction) => Promise<T>;
}): Promise<T> {
  const pending = new Map(
    uploads
      .filter((upload) => !upload.stored)
      .map((upload) => [upload.objectKey, upload]),
  );
  await mapLimit(
    [...pending.values()],
    sourceConcurrency,
    async ({ objectKey, bytes }) =>
      storeSource(
        { db, bucket },
        {
          projectId,
          objectKey,
          bytes: typeof bytes === "function" ? await bytes() : bytes,
        },
      ),
    {
      maxBytes: sourceBytesInFlight,
      size: ({ sizeBytes }) => Number(sizeBytes),
    },
  );
  return db.transaction(run);
}

// Queues keys that nodes stop referencing. Call it in the same transaction as
// the node change, so a rollback also discards the queue entry. `storeSource`
// also queues every new key, before the upload.
export async function retireSources(
  tx: Pick<SourceTransaction, "insert">,
  projectId: string,
  objectKeys: Iterable<string | null | undefined>,
) {
  const keys = new Set<string>();
  for (const key of objectKeys) if (key) keys.add(key);
  if (keys.size)
    await tx
      .insert(sourceCleanupQueue)
      .values([...keys].map((objectKey) => ({ projectId, objectKey })));
}

async function liveSourceKeys(
  db: Pick<Db, "select">,
  projectId: string,
  keys: string[],
) {
  const references = keys.length
    ? await db
        .select({ key: projectNode.objectKey })
        .from(projectNode)
        .where(
          and(
            eq(projectNode.projectId, projectId),
            isNull(projectNode.deletedAt),
            inArray(projectNode.objectKey, keys),
          ),
        )
    : [];
  return new Set(references.map((node) => node.key));
}

// R2 deletes at most 1,000 keys per call.
const garbageBatchSize = 1000;

// Deletes every object under a prefix that nothing refers to any more.
export async function deletePrefix(
  bucket: Pick<SourceBucket, "list" | "delete">,
  prefix: string,
) {
  let cursor: string | undefined;
  do {
    const page = await bucket.list({ prefix, cursor, limit: garbageBatchSize });
    if (page.objects.length)
      await bucket.delete(page.objects.map((object) => object.key));
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
}

// Operations read sources outside the transaction that looked them up, so a
// retired object outlives any of them.
const retiredMs = 60 * 60_000;

// Deletes queued source objects that no live node references. Work scales with
// recently replaced or deleted sources, not with the bucket. Because keys are
// unique per upload, no project lock or two-phase claim is needed.
export async function collectSourceGarbage({
  db,
  bucket,
  retiredBefore = new Date(Date.now() - retiredMs),
}: {
  db: Db;
  bucket: SourceBucket;
  retiredBefore?: Date;
}) {
  let lastId = 0n;
  for (;;) {
    const queued = await db
      .select()
      .from(sourceCleanupQueue)
      .where(
        and(
          gt(sourceCleanupQueue.id, lastId),
          lte(sourceCleanupQueue.createdAt, retiredBefore),
        ),
      )
      .orderBy(sourceCleanupQueue.id)
      .limit(garbageBatchSize);
    if (!queued.length) break;
    lastId = queued.at(-1)!.id;
    const byProject = new Map<string, string[]>();
    for (const row of queued) {
      const keys = byProject.get(row.projectId) ?? [];
      keys.push(row.objectKey);
      byProject.set(row.projectId, keys);
    }
    const toDelete = new Set<string>();
    for (const [projectId, projectKeys] of byProject) {
      const keys = [...new Set(projectKeys)];
      const kept = await liveSourceKeys(db, projectId, keys);
      const prefix = sourcePrefix(projectId);
      for (const key of keys)
        if (key.startsWith(prefix) && !kept.has(key)) toDelete.add(key);
    }
    if (toDelete.size) await bucket.delete([...toDelete]);
    await db.delete(sourceCleanupQueue).where(
      inArray(
        sourceCleanupQueue.id,
        queued.map((row) => row.id),
      ),
    );
  }
}
