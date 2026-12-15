import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { and, eq, isNull, sql } from "drizzle-orm";
import * as v from "valibot";

import { createDb, type Db } from "~/db";
import {
  collaborationRoom,
  projectCollaborator,
  projectNode,
  sourceCleanupQueue,
  user,
} from "~/db/schema";
import { plans } from "~/features/billing/plans";
import { projectMetadataVersion } from "~/features/projects/metadata";
import {
  encodeSource,
  sourceContentSchema,
  sourceHashFromKey,
} from "~/lib/storage";
import { collectSourceGarbage, type SourceBucket } from "~/lib/storage/server";

import { readSourceTree } from "../../src/features/builds/source-tree";
import { lockProject } from "../../src/features/projects/access";
import { getProjectMetadata } from "../../src/features/projects/metadata.server";
import {
  createProjectNode,
  renameProjectNode,
} from "../../src/features/projects/nodes.server";
import {
  deleteProjectNode,
  readProjectSource,
} from "../../src/features/projects/project-source.server";
import {
  createProject,
  getProject,
} from "../../src/features/projects/projects.server";
import {
  deleteTrashedProject,
  trashProject,
} from "../../src/features/projects/trash.server";
import { collectProjectSources } from "../collection";
import { saveProjectSource } from "../save-source";

export { ProjectCollaboration } from "../../src/features/collaboration/room";

// Test projects belong to a Free personal workspace.
const {
  sourceFileBytes: maxSourceFileBytes,
  sourceProjectBytes: maxSourceProjectBytes,
} = plans.free.limits;

async function deleteForever(db: Db, userId: string, projectId: string) {
  await trashProject({ db, userId, projectId });
  await deleteTrashedProject({ db, userId, projectId });
}

export default {
  async fetch(_request: Request, env: Env) {
    const db = createDb(env.HYPERDRIVE.connectionString);
    const bucket = env.SOURCES;
    const ownerId = crypto.randomUUID();
    const viewerId = crypto.randomUUID();
    const editorId = crypto.randomUUID();
    const source = (text: string) =>
      encodeSource(new TextEncoder().encode(text));
    try {
      for (const id of [ownerId, viewerId, editorId])
        await db.insert(user).values({
          id,
          name: "Source test",
          email: `${id}@example.com`,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      const created = await createProject({
        db,
        ownerId,
        data: {
          id: crypto.randomUUID(),
          name: `Sources ${crypto.randomUUID()}`,
        },
      });
      const projectId = created.id;
      const initial = await getProject({ db, bucket, ownerId, projectId });
      const main = initial.nodes.find((node) => node.name === "main.tex");
      const root = initial.nodes.find((node) => node.parentId === null);
      assert(main && root);
      await db.insert(projectCollaborator).values([
        { projectId, userId: viewerId, role: "viewer" },
        { projectId, userId: editorId, role: "editor" },
      ]);
      const pathProject = await createProject({
        db,
        ownerId,
        data: { id: crypto.randomUUID(), name: `Paths ${crypto.randomUUID()}` },
      });
      const pathDetails = await getProject({
        db,
        bucket,
        ownerId,
        projectId: pathProject.id,
      });
      const pathRoot = pathDetails.nodes.find((node) => node.parentId === null);
      assert(pathRoot);
      const pathFolder = await createProjectNode({
        db,
        bucket,
        ownerId,
        data: {
          id: crypto.randomUUID(),
          projectId: pathProject.id,
          parentId: pathRoot.id,
          name: "a".repeat(230),
          kind: "folder",
        },
      });
      const objectsBefore = (
        await bucket.list({ prefix: `projects/${pathProject.id}/sources/` })
      ).objects;
      for (const [parentId, name] of [
        [pathRoot.id, "chapter:1.tex"],
        [pathRoot.id, "a".repeat(241)],
        [pathRoot.id, "é".repeat(121)],
        [pathRoot.id, "OUT"],
        [pathFolder.id, "a".repeat(10)],
      ]) {
        const id = crypto.randomUUID();
        await assert.rejects(
          createProjectNode({
            db,
            bucket,
            ownerId,
            data: {
              id,
              projectId: pathProject.id,
              parentId: parentId ?? "",
              name: name ?? "",
              kind: "binary",
              content: source("must not store"),
            },
          }),
        );
        assert.equal(
          await db.query.projectNode.findFirst({ where: { id } }),
          undefined,
        );
      }
      await collectProjectSources({
        db,
        bucket,
        collaboration: env.COLLABORATION,
      });
      assert.deepEqual(
        (await bucket.list({ prefix: `projects/${pathProject.id}/sources/` }))
          .objects,
        objectsBefore,
      );
      const boundary = await createProjectNode({
        db,
        bucket,
        ownerId,
        data: {
          id: crypto.randomUUID(),
          projectId: pathProject.id,
          parentId: pathFolder.id,
          name: "12345.tex",
          kind: "text",
          content: source("preserved source"),
        },
      });
      await assert.rejects(
        renameProjectNode({
          db,
          userId: ownerId,
          data: {
            projectId: pathProject.id,
            nodeId: pathFolder.id,
            parentId: pathRoot.id,
            name: "b".repeat(231),
          },
        }),
        /240 UTF-8 bytes/,
      );
      // Simulate previously stored invalid paths, including an unreferenced source.
      await db
        .update(projectNode)
        .set({ name: "chapter:1.tex" })
        .where(eq(projectNode.id, boundary.id));
      const buildSnapshot = async () => {
        const tree = await readSourceTree(db, pathProject.id);
        assert(tree);
        return tree.snapshot();
      };
      await assert.rejects(buildSnapshot(), /colons/);
      await assert.rejects(
        renameProjectNode({
          db,
          userId: viewerId,
          data: {
            projectId: pathProject.id,
            nodeId: boundary.id,
            parentId: pathFolder.id,
            name: "intro.tex",
          },
        }),
        /Project not found/,
      );
      await renameProjectNode({
        db,
        userId: ownerId,
        data: {
          projectId: pathProject.id,
          nodeId: boundary.id,
          parentId: pathFolder.id,
          name: "intro.tex",
        },
      });
      await renameProjectNode({
        db,
        userId: ownerId,
        data: {
          projectId: pathProject.id,
          nodeId: pathFolder.id,
          parentId: pathRoot.id,
          name: "chapters",
        },
      });
      const recovered = await db.query.projectNode.findFirst({
        where: { id: boundary.id },
      });
      assert.equal(recovered?.parentId, pathFolder.id);
      assert.equal(recovered?.objectKey, boundary.sourceVersion.objectKey);
      assert.equal(
        await (await bucket.get(recovered?.objectKey ?? ""))?.text(),
        "preserved source",
      );
      assert.equal(
        (await buildSnapshot()).version,
        await projectMetadataVersion(
          await getProjectMetadata({
            db,
            projectId: pathProject.id,
            userId: ownerId,
          }),
        ),
        "Renaming away the colon makes the project compilable again",
      );
      await renameProjectNode({
        db,
        userId: ownerId,
        data: {
          projectId: pathProject.id,
          nodeId: boundary.id,
          parentId: pathRoot.id,
          name: "intro.tex",
        },
      });
      const moved = await db.query.projectNode.findFirst({
        where: { id: boundary.id },
      });
      assert.equal(moved?.parentId, pathRoot.id);
      assert.equal(moved?.objectKey, boundary.sourceVersion.objectKey);
      await assert.rejects(
        renameProjectNode({
          db,
          userId: ownerId,
          data: {
            projectId: pathProject.id,
            nodeId: pathFolder.id,
            parentId: pathFolder.id,
            name: "chapters",
          },
        }),
        /subtree/,
      );
      await deleteForever(db, ownerId, pathProject.id);
      await db.insert(collaborationRoom).values({ projectId: pathProject.id });
      await collectProjectSources({
        db,
        bucket,
        collaboration: env.COLLABORATION,
      });
      assert.equal(
        (
          await db
            .select()
            .from(collaborationRoom)
            .where(eq(collaborationRoom.projectId, pathProject.id))
        ).length,
        0,
      );

      const saved = await saveProjectSource({
        db,
        bucket,
        userId: ownerId,
        data: {
          projectId,
          nodeId: main.id,
          expectedObjectKey: null,
          content: source("é 🦉"),
        },
      });
      assert.match(
        saved.objectKey,
        new RegExp(
          `^projects/${projectId}/sources/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}-[0-9a-f]{64}$`,
        ),
      );
      assert.equal(
        sourceHashFromKey(saved.objectKey),
        createHash("sha256").update("é 🦉").digest("hex"),
      );
      const row = await db.query.projectNode.findFirst({
        where: { id: main.id },
      });
      assert.equal(row?.sizeBytes, 7n);
      assert.equal(row?.objectKey, saved.objectKey);
      assert.equal(row?.updatedAt.getTime(), saved.updatedAt);
      assert.equal(await (await bucket.get(saved.objectKey))?.text(), "é 🦉");

      const fresh = await getProject({
        db,
        bucket,
        ownerId: viewerId,
        projectId,
      });
      assert.equal(fresh.sourceContents[main.id], "é 🦉");
      assert.equal(fresh.canWrite, false);
      await assert.rejects(
        saveProjectSource({
          db,
          bucket,
          userId: viewerId,
          data: {
            projectId,
            nodeId: main.id,
            expectedObjectKey: saved.objectKey,
            content: source("forbidden"),
          },
        }),
        /Project not found/,
      );
      await assert.rejects(
        createProjectNode({
          db,
          bucket,
          ownerId: viewerId,
          data: {
            id: crypto.randomUUID(),
            projectId,
            parentId: root.id,
            name: "forbidden.bin",
            kind: "binary",
            content: "AA==",
          },
        }),
        /Project not found/,
      );
      await assert.rejects(
        readProjectSource({
          db,
          bucket,
          userId: crypto.randomUUID(),
          projectId,
          nodeId: main.id,
        }),
        /Project not found/,
      );

      const edited = await saveProjectSource({
        db,
        bucket,
        userId: editorId,
        data: {
          projectId,
          nodeId: main.id,
          expectedObjectKey: saved.objectKey,
          content: source("editor saved"),
        },
      });
      await assert.rejects(
        saveProjectSource({
          db,
          bucket,
          userId: ownerId,
          data: {
            projectId,
            nodeId: main.id,
            expectedObjectKey: saved.objectKey,
            content: source("stale overwrite"),
          },
        }),
        /changed on the server/,
      );
      // Operations read sources after their transaction, so collection waits.
      await collectSourceGarbage({ db, bucket });
      assert(await bucket.get(saved.objectKey));
      // Saving the same bytes again writes to a fresh unique key, so concurrent
      // collection of the retired key cannot race with the new save.
      {
        const deleting = Promise.withResolvers<void>();
        const releaseDelete = Promise.withResolvers<void>();
        let uploads = 0;
        const slowDelete: SourceBucket = {
          get: bucket.get.bind(bucket),
          put: bucket.put.bind(bucket),
          list: bucket.list.bind(bucket),
          delete: async (keys) => {
            deleting.resolve();
            await releaseDelete.promise;
            await bucket.delete(keys);
          },
        };
        const countingUpload: SourceBucket = {
          get: bucket.get.bind(bucket),
          list: bucket.list.bind(bucket),
          delete: bucket.delete.bind(bucket),
          put: async (...args: Parameters<SourceBucket["put"]>) => {
            uploads++;
            return bucket.put(...args);
          },
        };
        const collectorDb = createDb(env.HYPERDRIVE.connectionString);
        const collecting = collectProjectSources({
          db: collectorDb,
          bucket: slowDelete,
          collaboration: env.COLLABORATION,
        }).finally(() => void collectorDb.$client.end());
        await deleting.promise;
        const restored = await saveProjectSource({
          db,
          bucket: countingUpload,
          userId: ownerId,
          data: {
            projectId,
            nodeId: main.id,
            expectedObjectKey: edited.objectKey,
            content: source("é 🦉"),
          },
        });
        assert.notEqual(restored.objectKey, saved.objectKey);
        assert.equal(uploads, 1, "No retry needed with unique upload keys");
        releaseDelete.resolve();
        await collecting;
        assert.equal(await bucket.get(saved.objectKey), null);
        assert(await bucket.get(restored.objectKey));
        const restoredEdited = await saveProjectSource({
          db,
          bucket,
          userId: ownerId,
          data: {
            projectId,
            nodeId: main.id,
            expectedObjectKey: restored.objectKey,
            content: source("editor saved"),
          },
        });
        edited.objectKey = restoredEdited.objectKey;
        edited.updatedAt = restoredEdited.updatedAt;
      }
      await collectProjectSources({
        db,
        bucket,
        collaboration: env.COLLABORATION,
      });
      assert.equal(await bucket.get(saved.objectKey), null);
      assert(await bucket.get(edited.objectKey));

      const binaryBytes = new Uint8Array([0, 1, 127, 128, 255]);
      const binary = await createProjectNode({
        db,
        bucket,
        ownerId: editorId,
        data: {
          id: crypto.randomUUID(),
          projectId,
          parentId: root.id,
          name: "image.png",
          kind: "binary",
          content: encodeSource(binaryBytes),
        },
      });
      const duplicate = await createProjectNode({
        db,
        bucket,
        ownerId,
        data: {
          id: crypto.randomUUID(),
          projectId,
          parentId: root.id,
          name: "duplicate.png",
          kind: "binary",
          content: encodeSource(binaryBytes),
        },
      });
      assert.notEqual(
        binary.sourceVersion.objectKey,
        duplicate.sourceVersion.objectKey,
      );
      assert.equal(
        sourceHashFromKey(binary.sourceVersion.objectKey),
        sourceHashFromKey(duplicate.sourceVersion.objectKey),
      );
      await assert.rejects(
        db.transaction((tx) =>
          lockProject({ tx, projectId, userId: viewerId, access: "write" }),
        ),
        /Project not found/,
        "Viewers cannot compile",
      );
      assert.deepEqual(
        await readProjectSource({
          db,
          bucket,
          userId: viewerId,
          projectId,
          nodeId: binary.id,
        }),
        binaryBytes,
      );
      assert.equal(
        (await db.query.projectNode.findFirst({ where: { id: binary.id } }))
          ?.sizeBytes,
        5n,
      );
      const binaryEdit = await saveProjectSource({
        db,
        bucket,
        userId: editorId,
        data: {
          projectId,
          nodeId: binary.id,
          expectedObjectKey: binary.sourceVersion.objectKey,
          content: "AAEC",
        },
      });
      assert.deepEqual(
        await readProjectSource({
          db,
          bucket,
          userId: viewerId,
          projectId,
          nodeId: binary.id,
        }),
        new Uint8Array([0, 1, 2]),
      );
      await assert.rejects(
        deleteProjectNode({
          db,
          userId: viewerId,
          projectId,
          nodeId: binary.id,
        }),
        /Project not found/,
      );
      await deleteProjectNode({
        db,
        userId: editorId,
        projectId,
        nodeId: binary.id,
      });
      await collectProjectSources({
        db,
        bucket,
        collaboration: env.COLLABORATION,
      });
      assert.equal(await bucket.get(binaryEdit.objectKey), null);
      assert(await bucket.get(duplicate.sourceVersion.objectKey ?? ""));

      const beforeFailedCreate = await bucket.list({
        prefix: `projects/${projectId}/sources/`,
      });
      await assert.rejects(
        createProjectNode({
          db,
          bucket,
          ownerId,
          data: {
            id: crypto.randomUUID(),
            projectId,
            parentId: root.id,
            name: "duplicate.png",
            kind: "binary",
            content: source("orphan on failed DB insert"),
          },
        }),
      );
      await collectSourceGarbage({ db, bucket });
      assert.equal(
        (await bucket.list({ prefix: `projects/${projectId}/sources/` }))
          .objects.length,
        beforeFailedCreate.objects.length + 1,
        "The rejected upload remains during the cleanup grace period",
      );
      await collectProjectSources({
        db,
        bucket,
        collaboration: env.COLLABORATION,
      });
      assert.equal(
        (await bucket.list({ prefix: `projects/${projectId}/sources/` }))
          .objects.length,
        beforeFailedCreate.objects.length,
      );
      assert.equal(
        (await getProject({ db, bucket, ownerId, projectId })).sourceContents[
          main.id
        ],
        "editor saved",
      );

      const failureBucket: SourceBucket = {
        get: bucket.get.bind(bucket),
        list: bucket.list.bind(bucket),
        delete: bucket.delete.bind(bucket),
        put: async () => {
          throw new Error("R2 unavailable");
        },
      };
      await assert.rejects(
        saveProjectSource({
          db,
          bucket: failureBucket,
          userId: ownerId,
          data: {
            projectId,
            nodeId: main.id,
            expectedObjectKey: edited.objectKey,
            content: source("must not commit"),
          },
        }),
        /R2 unavailable/,
      );
      assert.equal(
        (await db.query.projectNode.findFirst({ where: { id: main.id } }))
          ?.objectKey,
        edited.objectKey,
      );

      const folder = await createProjectNode({
        db,
        bucket,
        ownerId,
        data: {
          id: crypto.randomUUID(),
          projectId,
          parentId: root.id,
          name: "nested",
          kind: "folder",
        },
      });
      const bib = await createProjectNode({
        db,
        bucket,
        ownerId,
        data: {
          id: crypto.randomUUID(),
          projectId,
          parentId: folder.id,
          name: "refs.bib",
          kind: "text",
          content: source("@book{é}"),
        },
      });
      assert.equal(
        (await getProject({ db, bucket, ownerId, projectId })).sourceContents[
          bib.id
        ],
        undefined,
        "Unopened non-main text files are not eagerly downloaded on project open",
      );
      assert.equal(
        new TextDecoder().decode(
          await readProjectSource({
            db,
            bucket,
            userId: ownerId,
            projectId,
            nodeId: bib.id,
          }),
        ),
        "@book{é}",
      );
      await deleteProjectNode({
        db,
        userId: ownerId,
        projectId,
        nodeId: folder.id,
      });
      await assert.rejects(
        readProjectSource({
          db,
          bucket,
          userId: ownerId,
          projectId,
          nodeId: bib.id,
        }),
        /File not found/,
      );
      await collectProjectSources({
        db,
        bucket,
        collaboration: env.COLLABORATION,
      });
      assert.equal(await bucket.get(bib.sourceVersion.objectKey ?? ""), null);

      await assert.rejects(
        saveProjectSource({
          db,
          bucket,
          userId: ownerId,
          data: {
            projectId,
            nodeId: main.id,
            expectedObjectKey: edited.objectKey,
            content: encodeSource(new Uint8Array(maxSourceFileBytes + 1)),
          },
        }),
        /File exceeds/,
      );
      const quotaProject = await createProject({
        db,
        ownerId,
        data: { id: crypto.randomUUID(), name: `Quota ${crypto.randomUUID()}` },
      });
      const quotaRoot = (
        await getProject({ db, bucket, ownerId, projectId: quotaProject.id })
      ).nodes.find((node) => node.parentId === null);
      assert(quotaRoot);
      const maxFile = encodeSource(new Uint8Array(maxSourceFileBytes));
      assert.equal(
        v.parse(sourceContentSchema, maxFile).length,
        maxFile.length,
      );
      for (let index = 0; index < 4; index++)
        await createProjectNode({
          db,
          bucket,
          ownerId,
          data: {
            id: crypto.randomUUID(),
            projectId: quotaProject.id,
            parentId: quotaRoot.id,
            name: `asset-${index}.bin`,
            kind: "binary",
            content: maxFile,
          },
        });
      const concurrent = await Promise.allSettled(
        ["a.bin", "b.bin"].map((name) =>
          createProjectNode({
            db,
            bucket,
            ownerId,
            data: {
              id: crypto.randomUUID(),
              projectId: quotaProject.id,
              parentId: quotaRoot.id,
              name,
              kind: "binary",
              content: maxFile,
            },
          }),
        ),
      );
      assert.equal(
        concurrent.filter((result) => result.status === "fulfilled").length,
        1,
      );
      const [usage] = await db
        .select({ total: sql<string>`sum(${projectNode.sizeBytes})` })
        .from(projectNode)
        .where(
          and(
            eq(projectNode.projectId, quotaProject.id),
            isNull(projectNode.deletedAt),
          ),
        );
      assert.equal(BigInt(usage?.total ?? 0), BigInt(maxSourceProjectBytes));
      // Normal collection touches only queued keys, never lists the bucket.
      const listing: SourceBucket = {
        get: bucket.get.bind(bucket),
        put: bucket.put.bind(bucket),
        delete: bucket.delete.bind(bucket),
        list: async () => {
          throw new Error("Queued collection must not list the bucket");
        },
      };
      await collectProjectSources({
        db,
        bucket: listing,
        collaboration: env.COLLABORATION,
      });
      const competingSaves = await Promise.allSettled(
        ["race-a", "race-b"].map((text) =>
          saveProjectSource({
            db,
            bucket,
            userId: editorId,
            data: {
              projectId,
              nodeId: main.id,
              expectedObjectKey: edited.objectKey,
              content: source(text),
            },
          }),
        ),
      );
      assert.equal(
        competingSaves.filter((result) => result.status === "fulfilled").length,
        1,
      );
      assert(
        ["race-a", "race-b"].includes(
          (await getProject({ db, bucket, ownerId, projectId })).sourceContents[
            main.id
          ] ?? "",
        ),
      );
      await deleteForever(db, ownerId, quotaProject.id);
      await deleteForever(db, ownerId, projectId);
      await collectProjectSources({
        db,
        bucket,
        collaboration: env.COLLABORATION,
      });
      assert.equal(
        (
          await db
            .select()
            .from(sourceCleanupQueue)
            .where(eq(sourceCleanupQueue.projectId, projectId))
        ).length,
        0,
      );
      // Both losing saves and deleted projects leave no orphaned objects.
      assert.equal(
        (await bucket.list({ prefix: `projects/${projectId}/sources/` }))
          .objects.length,
        0,
      );
      assert.equal(
        (await bucket.list({ prefix: `projects/${quotaProject.id}/sources/` }))
          .objects.length,
        0,
      );
      return new Response(
        "Source integration passed: real local R2, fresh reads, UTF-8 bytes, binary uploads, auth, conflicts, rollback, deduplication, recursive deletion, orphan GC, and concurrent quotas",
      );
    } finally {
      for (const id of [ownerId, viewerId, editorId])
        await db.delete(user).where(eq(user.id, id));
      await db.$client.end();
    }
  },
} satisfies ExportedHandler<Env>;
