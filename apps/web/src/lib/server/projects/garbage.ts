import {
  DeleteObjectsCommand,
  paginateListObjectsV2,
  type S3Client,
} from "@aws-sdk/client-s3";
import { and, eq, inArray, isNull, lte, notExists, sql } from "drizzle-orm";

import { RequestError } from "#lib/request-error.ts";
import { lockOrganizationWallet } from "#lib/server/billing/ledger.ts";
import { discardDocuments } from "#lib/server/collaboration.ts";
import type { Db, Transaction } from "#lib/server/db/index.ts";
import {
  objectGarbage,
  project,
  projectJob,
  projectNode,
} from "#lib/server/db/schema.ts";

/**
 * A build that has not reported back after this long never will: it is well past
 * the compile timeout, the compiler's queue wait and its last upload.
 */
export const BUILD_LOST_AFTER_MS = 10 * 60_000;

type Bucket = (typeof objectGarbage.$inferSelect)["bucket"];

/** Queues objects for deletion once the caller's transaction commits. */
export async function discardObjects(
  tx: Db | Transaction,
  opts: {
    organizationId: string;
    projectId: string;
    bucket: Bucket;
    keys: (string | null)[];
    deleteAfter?: Date;
  },
) {
  const keys = [...new Set(opts.keys.filter((key) => key !== null))];
  if (!keys.length) return;
  const { organizationId, projectId, bucket, deleteAfter } = opts;
  await tx
    .insert(objectGarbage)
    .values(
      keys.map((key) => ({
        organizationId,
        projectId,
        bucket,
        key,
        deleteAfter,
      })),
    )
    .onConflictDoNothing();
}

export const projectPrefix = (projectId: string) => `projects/${projectId}/`;

const UPLOAD_LOST_AFTER_MS = 10 * 60_000;

/**
 * Queues source objects before they are uploaded, so that an upload which stops
 * halfway leaves nothing behind. `keepUploads` takes them off the queue.
 */
export async function expectUploads(
  db: Db,
  opts: { organizationId: string; projectId: string; keys: string[] },
) {
  const deleteAfter = new Date(Date.now() + UPLOAD_LOST_AFTER_MS).toISOString();
  await db.execute(sql`
    insert into ${objectGarbage} (bucket, key, organization_id, project_id, delete_after)
    select 'sources', key, ${opts.organizationId}, ${opts.projectId}::uuid, ${deleteAfter}::timestamptz
    from unnest(${sql.param(opts.keys)}::text[]) as key
    on conflict (bucket, key) do update
    set delete_after = greatest(object_garbage.delete_after, excluded.delete_after)
  `);
}

/**
 * Keeps uploaded objects, in the transaction that refers to them. It holds the
 * wallet lock, so an object that is still queued or in use was not deleted.
 */
export async function keepUploads(
  tx: Transaction,
  projectId: string,
  keys: string[],
) {
  const queued = await tx
    .delete(objectGarbage)
    .where(
      and(
        eq(objectGarbage.bucket, "sources"),
        sql`${objectGarbage.key} = any(${sql.param(keys)}::text[])`,
      ),
    )
    .returning({ key: objectGarbage.key });
  if (queued.length === keys.length) return;
  const found = new Set<string | null>(queued.map(({ key }) => key));
  const nodes = await tx
    .select({ key: projectNode.objectKey })
    .from(projectNode)
    .where(
      and(eq(projectNode.projectId, projectId), isNull(projectNode.deletedAt)),
    );
  for (const { key } of nodes) found.add(key);
  if (!keys.every((key) => found.has(key)))
    throw new RequestError(409, "The upload took too long. Try again.");
}

/** Queues everything a project stored, before its rows are deleted. */
export async function discardProject(
  tx: Db | Transaction,
  opts: { organizationId: string; projectId: string },
) {
  for (const bucket of ["sources", "artifacts"] as const)
    await discardObjects(tx, {
      ...opts,
      bucket,
      keys: [projectPrefix(opts.projectId)],
      // Running builds may still be reading sources and uploading artifacts.
      deleteAfter: new Date(Date.now() + BUILD_LOST_AFTER_MS),
    });
  const files = await tx
    .select({ id: projectNode.id })
    .from(projectNode)
    .where(
      and(
        eq(projectNode.projectId, opts.projectId),
        eq(projectNode.kind, "text"),
        isNull(projectNode.deletedAt),
      ),
    );
  await discardObjects(tx, {
    ...opts,
    bucket: "documents",
    keys: files.map(({ id }) => id),
  });
}

/**
 * Runs `read` while no source object of the project can be deleted, for
 * operations that list files first and download them after.
 */
export function withProjectObjects<T>(
  db: Db,
  projectId: string,
  read: (tx: Transaction) => Promise<T>,
) {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock_shared(hashtextextended(${`objects:${projectId}`}, 0))`,
    );
    return read(tx);
  });
}

/**
 * Deletes queued objects that nothing references, for one project or for all.
 * Writers name objects by content, so a queued key can be in use again. Holding
 * the wallet lock, which every source write takes, keeps that answer current.
 */
export async function collectGarbage(db: Db, s3: S3Client, projectId?: string) {
  const due = lte(objectGarbage.deleteAfter, new Date());
  const projects = await db
    .selectDistinct({
      organizationId: objectGarbage.organizationId,
      projectId: objectGarbage.projectId,
    })
    .from(objectGarbage)
    .where(projectId ? and(due, eq(objectGarbage.projectId, projectId)) : due);
  for (const owner of projects) {
    try {
      await db.transaction((tx) => collectProject(tx, s3, owner));
      await collectDocuments(db, owner.projectId);
    } catch (error) {
      // The rows remain, so the next collection retries.
      console.error("Stored objects were not deleted", owner.projectId, error);
    }
  }
}

/** A deleted file never returns, so its live document needs no lock. */
async function collectDocuments(db: Db, projectId: string) {
  const queued = and(
    eq(objectGarbage.projectId, projectId),
    eq(objectGarbage.bucket, "documents"),
  );
  const documents = await db
    .select({ id: objectGarbage.key })
    .from(objectGarbage)
    .where(
      and(
        queued,
        notExists(
          db
            .select({ id: projectNode.id })
            .from(projectNode)
            .where(
              and(
                sql`${projectNode.id}::text = ${objectGarbage.key}`,
                isNull(projectNode.deletedAt),
              ),
            ),
        ),
      ),
    );
  if (!documents.length) return;
  const ids = documents.map(({ id }) => id);
  await discardDocuments(projectId, ids);
  await db
    .delete(objectGarbage)
    .where(and(queued, inArray(objectGarbage.key, ids)));
}

async function collectProject(
  tx: Transaction,
  s3: S3Client,
  { organizationId, projectId }: { organizationId: string; projectId: string },
) {
  await lockOrganizationWallet(tx, organizationId);
  const {
    rows: [reads],
  } = await tx.execute<{ idle: boolean }>(
    sql`select pg_try_advisory_xact_lock(hashtextextended(${`objects:${projectId}`}, 0)) as idle`,
  );
  if (!reads?.idle) return;

  const garbage = await tx
    .select()
    .from(objectGarbage)
    .where(
      and(
        eq(objectGarbage.projectId, projectId),
        lte(objectGarbage.deleteAfter, new Date()),
      ),
    );
  const [nodes, builds] = await Promise.all([
    tx
      .select({ key: projectNode.objectKey })
      .from(projectNode)
      .where(
        and(
          eq(projectNode.projectId, projectId),
          isNull(projectNode.deletedAt),
        ),
      ),
    tx
      .select({ keys: projectJob.sourceKeys })
      .from(projectJob)
      .where(
        and(
          eq(projectJob.projectId, projectId),
          eq(projectJob.status, "running"),
        ),
      ),
  ]);
  const live = new Set(nodes.map(({ key }) => key));
  const [remaining] = await tx
    .select({ id: project.id })
    .from(project)
    .where(eq(project.id, projectId));
  if (remaining) live.add(projectPrefix(projectId));
  const building = new Set(builds.flatMap(({ keys }) => keys ?? []));

  for (const bucket of ["sources", "artifacts"] as const) {
    const settled = garbage.filter(
      (item) =>
        item.bucket === bucket &&
        (live.has(item.key) || !building.has(item.key)),
    );
    if (!settled.length) continue;
    const dead = settled.flatMap(({ key }) => (live.has(key) ? [] : [key]));
    await deleteObjects(s3, bucket, dead);
    await tx.delete(objectGarbage).where(
      and(
        eq(objectGarbage.bucket, bucket),
        inArray(
          objectGarbage.key,
          settled.map(({ key }) => key),
        ),
      ),
    );
  }
}

/** Deletes objects by key, and everything under a key that ends in a slash. */
async function deleteObjects(
  s3: S3Client,
  bucket: "sources" | "artifacts",
  keys: string[],
) {
  const { env } = await import("cloudflare:workers");
  const Bucket =
    bucket === "sources" ? env.SOURCES_BUCKET : env.ARTIFACTS_BUCKET;
  const objects = keys.filter((key) => !key.endsWith("/"));
  for (const Prefix of keys.filter((key) => key.endsWith("/")))
    for await (const { Contents = [] } of paginateListObjectsV2(
      { client: s3 },
      { Bucket, Prefix },
    ))
      objects.push(...Contents.flatMap(({ Key }) => Key ?? []));
  // DeleteObjects takes at most 1,000 keys.
  for (let from = 0; from < objects.length; from += 1000) {
    const { Errors } = await s3.send(
      new DeleteObjectsCommand({
        Bucket,
        Delete: {
          Quiet: true,
          Objects: objects.slice(from, from + 1000).map((Key) => ({ Key })),
        },
      }),
    );
    if (Errors?.length)
      throw new Error(
        `Storage refused to delete ${Errors[0]?.Key}: ${Errors[0]?.Message}`,
      );
  }
}
