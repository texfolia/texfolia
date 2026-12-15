import assert from "node:assert/strict";

import { and, eq } from "drizzle-orm";
import type { Miniflare } from "miniflare";
import * as v from "valibot";
import * as Y from "yjs";

import type { Db } from "~/db";
import {
  member,
  organization,
  project,
  projectCollaborator,
  projectJob,
  projectNode,
} from "~/db/schema";
import { awarenessFrame } from "~/features/collaboration/protocol";

import {
  connectDocument,
  type DocumentClient,
  eventually,
  projectSocketUrl,
} from "./client";

async function bounded<T>(promise: Promise<T>, label: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), 12_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// The labels of the build events a tab received.
function labels({ events }: DocumentClient) {
  return events.flatMap((frame) => {
    if (frame === "pdf") return [];
    const event: unknown = JSON.parse(frame);
    return typeof event === "object" &&
      event !== null &&
      "label" in event &&
      typeof event.label === "string"
      ? [event.label]
      : [];
  });
}

export async function checkRevocation({
  mf,
  db,
  origin,
  ownerId,
  editorId,
  viewerId,
  cookies,
}: {
  mf: Miniflare;
  db: Db;
  origin: string;
  ownerId: string;
  editorId: string;
  viewerId: string;
  cookies: Map<string, string>;
}) {
  for (const ownership of ["personal", "organization"] as const) {
    for (const trigger of ["source", "awareness", "idle"] as const) {
      console.log(`Checking ${ownership} revocation on ${trigger}`);
      const projectId = crypto.randomUUID();
      const nodeId = crypto.randomUUID();
      const organizationId = crypto.randomUUID();
      const removedMembershipId = crypto.randomUUID();
      const jobId = crypto.randomUUID();
      const clients: DocumentClient[] = [];
      const streams: ReadableStreamDefaultReader<Uint8Array>[] = [];
      const headers = (userId: string) => ({
        Cookie: cookies.get(userId) ?? "",
        Origin: origin,
      });
      const socketUrl = projectSocketUrl(origin, projectId);
      try {
        if (ownership === "organization") {
          await db.insert(organization).values({
            id: organizationId,
            name: "Revocation",
            slug: organizationId,
            createdAt: new Date(),
          });
          await db.insert(member).values(
            [ownerId, editorId, viewerId].map((userId) => ({
              id:
                userId === editorId ? removedMembershipId : crypto.randomUUID(),
              organizationId,
              userId,
              role: userId === editorId ? "admin" : "member",
              createdAt: new Date(),
            })),
          );
        }
        await db.insert(project).values({
          id: projectId,
          name: projectId,
          ...(ownership === "personal" ? { ownerId } : { organizationId }),
        });
        await db.insert(projectNode).values({
          id: nodeId,
          projectId,
          name: "main.tex",
          kind: "text",
          sizeBytes: 0n,
        });
        await db
          .insert(projectJob)
          .values({ id: jobId, projectId, sizeBytes: 0n });
        if (ownership === "personal")
          await db.insert(projectCollaborator).values([
            { projectId, userId: editorId, role: "editor" },
            { projectId, userId: viewerId, role: "viewer" },
          ]);

        // A tab with both the file and project event stream open.
        async function connect(userId: string) {
          const client = await connectDocument({
            mf,
            origin,
            projectId,
            nodeId,
            headers: headers(userId),
            listen: true,
          });
          clients.push(client);
          // The latest build, whichever that is by now.
          await eventually(
            () => labels(client).length > 0,
            "Opening events timed out",
          );
          return client;
        }
        async function changeAccess(
          action: "grant" | "revoke" | "member-removed",
          body: Record<string, string>,
        ) {
          const response = await mf.dispatchFetch(
            `${origin}/access/${action}/${projectId}`,
            {
              method: "POST",
              headers: { "X-Owner": ownerId },
              body: JSON.stringify(body),
            },
          );
          assert.equal(response.status, 204, `Access ${action} failed`);
        }
        async function usage() {
          const response = await mf.dispatchFetch(
            `${origin}/usage/${projectId}`,
          );
          return v.parse(
            v.object({ databaseUses: v.number(), alarms: v.number() }),
            await response.json(),
          );
        }
        // Edits, cursors and build events for users with unchanged access must
        // not touch Postgres.
        async function checkTrafficSkipsDatabase(
          author: DocumentClient,
          peers: DocumentClient[],
        ) {
          for (let attempt = 0; ; attempt++) {
            const before = await usage();
            const checks = (await builds()).checks;
            for (let index = 0; index < 10; index++) {
              const vector = Y.encodeStateVector(author.doc);
              author.doc.getText("source").insert(0, "k");
              author.send({
                type: "update",
                update: Y.encodeStateAsUpdate(author.doc, vector),
              });
              author.send({
                type: "awareness",
                update: awarenessFrame(123, attempt * 10 + index + 2, {
                  cursor: null,
                }),
              });
              await emit(`traffic-${attempt}-${index}`);
            }
            const expected = author.doc.getText("source").toString();
            await eventually(
              () =>
                peers.every(
                  (peer) =>
                    peer.doc.getText("source").toString() === expected &&
                    labels(peer).includes(`traffic-${attempt}-9`),
                ),
              "Peers missed edits or events",
            );
            const after = await usage();
            // The flush and access alarms query Postgres by design.
            if (after.alarms !== before.alarms && attempt < 3) continue;
            assert.equal(
              after.databaseUses,
              before.databaseUses,
              "Edits or events queried Postgres",
            );
            assert.equal((await builds()).checks, checks);
            return;
          }
        }
        async function emit(body: string) {
          await fetch(`${origin}/fixture/emit/${projectId}`, {
            method: "POST",
            body,
          });
        }
        async function openPdf(userId: string) {
          const response = await fetch(
            `${origin}/api/compile/${projectId}?job=${jobId}&preview=pdf`,
            { headers: headers(userId) },
          );
          assert.equal(response.status, 200);
          assert(response.body);
          const reader = response.body.getReader();
          streams.push(reader);
          assert.match(
            new TextDecoder().decode(
              (await bounded(reader.read(), "Initial stream timed out")).value,
            ),
            /attached/,
          );
          return reader;
        }
        const owner = await connect(ownerId);
        const recipient = await connect(editorId);
        const viewer = await connect(viewerId);
        // An edit acknowledged by the room before revocation must still reach R2.
        const accepted = `accepted-${crypto.randomUUID()}`;
        recipient.doc.getText("source").insert(0, accepted);
        recipient.send({
          type: "update",
          update: Y.encodeStateAsUpdate(recipient.doc),
        });
        await eventually(
          () => owner.doc.getText("source").toString() === accepted,
          "Accepted edit missing",
        );
        if (ownership === "personal" && trigger === "source")
          await checkTrafficSkipsDatabase(owner, [recipient, viewer]);
        const revokedPdf = await openPdf(editorId);
        // Chunks and events for viewers with unchanged access skip Postgres.
        const { checks } = await builds();
        for (let index = 0; index < 20; index++) {
          await emit(`progress-${index}`);
          await bounded(revokedPdf.read(), "PDF chunk missing");
        }
        await eventually(
          () =>
            [recipient, viewer].every((client) =>
              labels(client).includes("progress-19"),
            ),
          "Viewers missed progress",
        );
        assert.equal(
          (await builds()).checks,
          checks,
          "Chunks queried Postgres",
        );
        // Events arrive in the order they were sent.
        assert.deepEqual(
          labels(viewer).filter((label) => label.startsWith("progress-")),
          Array.from({ length: 20 }, (_, index) => `progress-${index}`),
        );

        if (ownership === "personal") {
          await changeAccess("grant", {
            email: `${editorId}@example.com`,
            role: "viewer",
          });
          recipient.send({
            type: "sync",
            vector: Y.encodeStateVector(recipient.doc),
          });
          await eventually(
            () =>
              recipient.messages.some((m) => m.type === "sync" && !m.canWrite),
            "Viewer reconnect/sync lost read access",
          );
          const denied = new Y.Doc();
          denied.getText("source").insert(0, "DENIED");
          recipient.send({
            type: "update",
            update: Y.encodeStateAsUpdate(denied),
          });
          denied.destroy();
          await eventually(
            () =>
              recipient.messages.some(
                (m) =>
                  m.type === "error" &&
                  m.message.includes("Viewers cannot edit"),
              ),
            "Downgraded editor could write",
          );
        } else {
          await db
            .update(member)
            .set({ role: "member" })
            .where(eq(member.id, removedMembershipId));
        }
        // Role changes preserve live reads for both personal viewers and organization members.
        await emit("role-change");
        await eventually(
          () =>
            [recipient, viewer].every((client) =>
              labels(client).includes("role-change"),
            ),
          "Role change lost events",
        );
        assert.match(
          new TextDecoder().decode(
            (await bounded(revokedPdf.read(), "PDF role chunk missing")).value,
          ),
          /role-change/,
        );
        assert.equal(recipient.closeCode(), 0);
        const receivedBefore = recipient.messages.length;
        const eventsBefore = recipient.events.length;

        // Idle revocation skips the notification to exercise the alarm backstop.
        if (ownership === "personal" && trigger !== "idle")
          await changeAccess("revoke", { userId: editorId });
        else if (ownership === "personal")
          await db
            .delete(projectCollaborator)
            .where(
              and(
                eq(projectCollaborator.projectId, projectId),
                eq(projectCollaborator.userId, editorId),
              ),
            );
        else {
          await db.delete(member).where(eq(member.id, removedMembershipId));
          if (trigger !== "idle")
            await changeAccess("member-removed", {
              organizationId,
              userId: editorId,
            });
        }
        // The recipient sends nothing after deletion, including no application pings.
        const secret = `secret-${crypto.randomUUID()}`;
        if (trigger === "source") {
          owner.doc.getText("source").insert(0, secret);
          owner.send({
            type: "update",
            update: Y.encodeStateAsUpdate(owner.doc),
          });
          await eventually(
            () => viewer.doc.getText("source").toString().includes(secret),
            "Authorized viewer lost source updates",
          );
        } else if (trigger === "awareness") {
          const before = viewer.messages.filter(
            (m) => m.type === "awareness",
          ).length;
          owner.send({
            type: "awareness",
            update: awarenessFrame(123, 1, { cursor: null }),
          });
          await eventually(
            () =>
              viewer.messages.filter((m) => m.type === "awareness").length >
              before,
            "Authorized viewer lost awareness",
          );
        } else {
          // Wake the alarm from hibernation rather than relying on an in-memory timer.
          await mf.unsafeEvictDurableObject(
            "collaboration-test",
            "ProjectCollaboration",
            { name: projectId, webSockets: "hibernate" },
          );
          await mf.dispatchFetch(`${origin}/backstop/${projectId}`);
        }
        await eventually(
          () =>
            recipient.closeCode() !== 0 ||
            recipient.messages.length > receivedBefore,
          "Silent revoked socket stayed open",
        );
        assert.equal(
          recipient.messages.length,
          receivedBefore,
          "Revoked socket received source or awareness data",
        );
        assert.equal(recipient.closeCode(), 1008);
        await eventually(
          () => recipient.eventCloseCode() === 1008,
          "Revoked project event socket stayed open",
        );
        const pdfEnd = revokedPdf.read();
        // A missed notice is caught when the stream's access check expires.
        if (trigger === "idle")
          await fetch(`${origin}/fixture/backstop/${projectId}`);
        await emit(secret);
        await eventually(
          () => labels(viewer).includes(secret),
          "Authorized viewer lost build updates",
        );
        assert.equal(
          recipient.events.length,
          eventsBefore,
          "Events leaked a post-removal payload",
        );
        assert.equal(
          (await bounded(pdfEnd, "Revoked PDF stayed open")).done,
          true,
          "PDF leaked a post-removal payload",
        );
        // Tabs stay connected while either object hibernates.
        for (const className of ["BuildsFixture", "ProjectCollaboration"]) {
          await mf.unsafeEvictDurableObject("collaboration-test", className, {
            name: projectId,
            webSockets: "hibernate",
          });
          await emit(`woken-${className}`);
          await eventually(
            () => labels(viewer).includes(`woken-${className}`),
            "Hibernated viewer lost build updates",
          );
        }
        assert.equal(viewer.closeCode(), 0);
        await eventually(async () => {
          const row = await db.query.projectNode.findFirst({
            where: { id: nodeId },
          });
          if (!row?.objectKey) return false;
          return (
            (
              await (
                await (await mf.getR2Bucket("SOURCES")).get(row.objectKey)
              )?.text()
            )?.includes(accepted) ?? false
          );
        }, "Accepted edit did not survive revocation");
        assert.equal(
          (
            await mf.dispatchFetch(socketUrl, {
              headers: { ...headers(editorId), Upgrade: "websocket" },
            })
          ).status,
          404,
          "Revoked socket reconnected",
        );
        assert.equal(
          (await fetch(socketUrl, { headers: headers(viewerId) })).status,
          426,
          "Collaboration answered without a socket",
        );
        assert.equal(
          (
            await mf.dispatchFetch(socketUrl, {
              headers: {
                ...headers(viewerId),
                Origin: "https://example.com",
                Upgrade: "websocket",
              },
            })
          ).status,
          403,
          "Another site opened the project socket",
        );
        assert.equal(
          (
            await fetch(
              `${origin}/api/compile/${projectId}?job=${jobId}&preview=pdf`,
              { headers: headers(editorId) },
            )
          ).status,
          404,
        );
        // Existing viewer access is still valid through authenticated reconnects.
        const reconnected = await connect(viewerId);
        assert.equal(
          reconnected.doc.getText("source").toString(),
          owner.doc.getText("source").toString(),
        );
        assert.equal(
          (
            await mf.dispatchFetch(socketUrl, {
              headers: { Origin: origin, Upgrade: "websocket" },
            })
          ).status,
          401,
        );
        for (const client of [owner, recipient, viewer, reconnected])
          client.doc.destroy();
      } finally {
        await Promise.all(
          streams.map((reader) => reader.cancel().catch(() => {})),
        );
        for (const client of clients) client.close();
        await eventually(
          async () => (await builds()).recipients === 0,
          "Upstream compiler subscriptions were not cancelled",
        );
        await db.delete(project).where(eq(project.id, projectId));
        if (ownership === "organization")
          await db
            .delete(organization)
            .where(eq(organization.id, organizationId));
      }

      async function builds() {
        const response = await fetch(
          `${origin}/fixture/subscribers/${projectId}`,
        );
        return v.parse(
          v.object({ recipients: v.number(), checks: v.number() }),
          await response.json(),
        );
      }
    }
  }
}
