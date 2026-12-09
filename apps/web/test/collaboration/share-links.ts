import assert from "node:assert/strict";

import type { Db } from "@texfolia/db";
import { project, projectCollaborator, projectNode } from "@texfolia/db/schema";
import { eq } from "drizzle-orm";
import type { Miniflare } from "miniflare";
import * as v from "valibot";
import * as Y from "yjs";

import {
  awarenessFrame,
  type MultiplexServerMessage,
} from "#/lib/collaboration/protocol";
import { shareCookieName } from "#/lib/sharing/share-token";

import {
  connectDocument,
  type DocumentClient,
  eventually,
  projectSocketUrl,
} from "./client";

const createdLink = v.object({
  id: v.pipe(v.string(), v.uuid()),
  token: v.string(),
});

// Share links. Anonymous guests present a view link's token in the share
// cookie: read-only, no presence, and revocable live. Comment and edit links
// do nothing without an account; redeemed by one, they grant its role until
// the link is revoked.
export async function checkShareLinks({
  mf,
  db,
  origin,
  ownerId,
  editorId,
  linkedId,
  cookies,
}: {
  mf: Miniflare;
  db: Db;
  origin: string;
  ownerId: string;
  editorId: string;
  // Has no access until it redeems an edit link.
  linkedId: string;
  cookies: Map<string, string>;
}) {
  console.log("Checking share-link collaboration access");
  const projectId = crypto.randomUUID();
  const nodeId = crypto.randomUUID();
  const clients: DocumentClient[] = [];
  const socketUrl = projectSocketUrl(origin, projectId);
  try {
    await db
      .insert(project)
      .values({ id: projectId, name: projectId, ownerId });
    await db.insert(projectNode).values({
      id: nodeId,
      projectId,
      name: "main.tex",
      kind: "text",
      sizeBytes: 0n,
    });
    await db
      .insert(projectCollaborator)
      .values({ projectId, userId: editorId, role: "editor" });

    async function access(action: string, body: Record<string, string>) {
      const response = await mf.dispatchFetch(
        `${origin}/access/${action}/${projectId}`,
        {
          method: "POST",
          headers: { "X-Owner": ownerId },
          body: JSON.stringify(body),
        },
      );
      assert(response.ok, `Share ${action} failed`);
      return response;
    }
    const create = async (role: string) =>
      v.parse(
        createdLink,
        await (await access("share-create", { role })).json(),
      );
    const link = await create("viewer");
    const otherLink = await create("viewer");
    const commentLink = await create("commenter");
    const editLink = await create("editor");
    const shareCookie = (token: string) =>
      `${shareCookieName(projectId)}=${token}`;

    // Every tab follows the project's events on its socket, as the browser does.
    async function connect(
      clientId: number,
      auth: { userId: string } | { token: string },
    ) {
      const client = await connectDocument({
        mf,
        origin,
        projectId,
        nodeId,
        clientId,
        listen: true,
        headers: {
          Origin: origin,
          Cookie:
            "userId" in auth
              ? (cookies.get(auth.userId) ?? "")
              : shareCookie(auth.token),
        },
      });
      clients.push(client);
      await eventually(
        () => client.events.length > 0,
        "Opening events timed out",
      );
      return client;
    }
    const awareness = (messages: MultiplexServerMessage[]) =>
      messages.filter((m) => m.type === "awareness").length;
    const includes = (client: DocumentClient, text: string) =>
      client.events.some((frame) => frame.includes(text));

    const owner = await connect(1, { userId: ownerId });
    const editor = await connect(2, { userId: editorId });
    const guest = await connect(3, { token: link.token });
    const sync = guest.messages.find((m) => m.type === "sync");
    assert(sync?.type === "sync");
    assert.equal(sync.canWrite, false, "Share links are read-only");
    assert.equal(sync.user.name, "Guest");

    // Guests receive live edits.
    owner.doc.getText("source").insert(0, "shared text");
    owner.send({
      type: "update",
      update: Y.encodeStateAsUpdate(owner.doc),
    });
    await eventually(
      () => guest.doc.getText("source").toString() === "shared text",
      "Guest missed a live edit",
    );

    // Guests cannot write.
    const denied = new Y.Doc();
    denied.getText("source").insert(0, "DENIED");
    guest.send({
      type: "update",
      update: Y.encodeStateAsUpdate(denied),
    });
    denied.destroy();
    await eventually(
      () =>
        guest.messages.some(
          (m) =>
            m.type === "error" && m.message.includes("Viewers cannot edit"),
        ),
      "Guest could write",
    );

    // Guests neither publish nor see presence. The guest's frame is sent
    // first; the editor's frame arriving later shows the room processed both.
    const ownerAwareness = awareness(owner.messages);
    guest.send({
      type: "awareness",
      update: awarenessFrame(3, 1, { cursor: null }),
    });
    editor.send({
      type: "awareness",
      update: awarenessFrame(2, 1, { cursor: null }),
    });
    await eventually(
      () => awareness(owner.messages) > ownerAwareness,
      "Owner missed editor presence",
    );
    assert.equal(
      awareness(owner.messages),
      ownerAwareness + 1,
      "Guest presence reached collaborators",
    );
    assert.equal(awareness(guest.messages), 0, "Guest saw collaborators");
    assert.equal(
      owner.doc.getText("source").toString(),
      "shared text",
      "Guest edit reached the room",
    );

    // Without an account, comment and edit links open nothing, and a token in
    // the URL is not a credential.
    for (const [headers, label] of [
      [{ Cookie: shareCookie(commentLink.token) }, "comment link"],
      [{ Cookie: shareCookie(editLink.token) }, "edit link"],
      [{}, "token in the URL"],
    ] as const)
      assert.equal(
        (
          await mf.dispatchFetch(`${socketUrl}&share=${link.token}`, {
            headers: { Origin: origin, Upgrade: "websocket", ...headers },
          })
        ).status,
        401,
        `Anonymous ${label} opened a source`,
      );

    // An account that redeems an edit link edits through it.
    await access("share-redeem", { token: editLink.token, userId: linkedId });
    const linked = await connect(5, { userId: linkedId });
    const linkedSync = linked.messages.find((m) => m.type === "sync");
    assert(linkedSync?.type === "sync");
    assert.equal(linkedSync.canWrite, true, "Edit link did not grant editing");

    // Guests follow the live build stream on the same socket, but comments
    // reach only signed-in people.
    const other = await connect(6, { token: otherLink.token });
    // A tab that never asks for events gets none.
    const quiet = await connectDocument({
      mf,
      origin,
      projectId,
      nodeId,
      clientId: 7,
      headers: { Origin: origin, Cookie: cookies.get(editorId) ?? "" },
    });
    clients.push(quiet);
    const comment = `comment-${crypto.randomUUID()}`;
    await fetch(`${origin}/fixture/comment/${projectId}`, {
      method: "POST",
      body: comment,
    });
    const build = `build-${crypto.randomUUID()}`;
    await fetch(`${origin}/fixture/emit/${projectId}`, {
      method: "POST",
      body: build,
    });
    await eventually(
      () =>
        [owner, editor, guest, other].every((client) =>
          includes(client, build),
        ) && [owner, editor].every((client) => includes(client, comment)),
      "Tabs missed project events",
    );
    assert(
      ![guest, other].some((client) => includes(client, comment)),
      "Guests received a comment event",
    );
    assert.deepEqual(quiet.events, [], "A tab that never listened got events");

    // Revocation closes the guest's socket, which carried both; other links
    // keep working.
    const before = guest.messages.length;
    const eventsBefore = guest.events.length;
    await access("share-revoke", { linkId: link.id });
    const secret = `secret-${crypto.randomUUID()}`;
    owner.doc.getText("source").insert(0, secret);
    owner.send({
      type: "update",
      update: Y.encodeStateAsUpdate(owner.doc, Y.encodeStateVector(editor.doc)),
    });
    await eventually(
      () => editor.doc.getText("source").toString().includes(secret),
      "Editor missed an edit after revocation",
    );
    await eventually(
      () => guest.closeCode() !== 0 || guest.messages.length > before,
      "Revoked guest socket stayed open",
    );
    assert.equal(guest.messages.length, before, "Revoked guest got data");
    assert.equal(guest.closeCode(), 1008);
    await fetch(`${origin}/fixture/emit/${projectId}`, {
      method: "POST",
      body: secret,
    });
    await eventually(
      () => includes(other, secret),
      "Another link lost build updates",
    );
    assert.equal(guest.events.length, eventsBefore, "Revoked guest got events");
    assert.equal(
      (
        await mf.dispatchFetch(socketUrl, {
          headers: {
            Origin: origin,
            Upgrade: "websocket",
            Cookie: shareCookie(link.token),
          },
        })
      ).status,
      401,
      "Revoked link reconnected",
    );
    // Revoking the edit link ends the access it gave the account, live.
    await access("share-revoke", { linkId: editLink.id });
    await eventually(
      () => linked.closeCode() !== 0,
      "Revoked link grant kept its socket",
    );
    assert.equal(linked.closeCode(), 1008);
    assert.equal(
      (
        await mf.dispatchFetch(socketUrl, {
          headers: {
            Origin: origin,
            Upgrade: "websocket",
            Cookie: cookies.get(linkedId) ?? "",
          },
        })
      ).status,
      404,
      "Revoked link grant reconnected",
    );
    for (const client of clients) client.doc.destroy();
  } finally {
    for (const { socket } of clients)
      if (socket.readyState === 1) socket.close();
    await db.delete(project).where(eq(project.id, projectId));
  }
}
