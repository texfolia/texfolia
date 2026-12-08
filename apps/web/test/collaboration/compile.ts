import assert from "node:assert/strict";

import type { Db } from "@texfolia/db";
import { projectCollaborator } from "@texfolia/db/schema";
import type { Miniflare } from "miniflare";
import * as v from "valibot";
import * as Y from "yjs";

import type { CompileRequest } from "#/lib/builds/compile-request";
import {
  type CompileMessage,
  type CompileReply,
  decodeCompileReply,
  decodeMultiplexServerMessage,
  encodeCompileMessage,
  encodeMultiplexClientMessage,
  multiplexCollaborationProtocol,
} from "#/lib/collaboration/protocol";
import { sourceHashFromKey } from "#/lib/storage";

import { createProject } from "../../src/lib/projects/projects.server";

// Cmd+S: one message on the project's socket saves every unsaved document,
// collaborators' too, then asks the project's builds to build.
export async function checkCompile({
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
  console.log("Checking save and compile");
  const { id: projectId } = await createProject({
    db,
    ownerId,
    data: { id: crypto.randomUUID(), name: "Save and compile" },
  });
  await db.insert(projectCollaborator).values([
    { projectId, userId: editorId, role: "editor" },
    { projectId, userId: viewerId, role: "viewer" },
  ]);
  const main = await db.query.projectNode.findFirst({
    where: { projectId, name: "main.tex" },
  });
  assert(main);
  const nodeId = main.id;
  const sockets: { close(): void }[] = [];

  async function connect(userId: string) {
    const response = await mf.dispatchFetch(
      `${origin}/api/collaboration/${projectId}?protocol=${multiplexCollaborationProtocol}`,
      {
        headers: {
          Origin: origin,
          Upgrade: "websocket",
          Cookie: cookies.get(userId) ?? "",
        },
      },
    );
    assert.equal(response.status, 101, "Project socket did not open");
    const socket = response.webSocket;
    assert(socket);
    socket.accept();
    sockets.push(socket);
    const doc = new Y.Doc();
    const synced = Promise.withResolvers<void>();
    const replies = new Map<string, (reply: CompileReply) => void>();
    socket.addEventListener("message", (event) => {
      const reply = decodeCompileReply(event.data);
      if (reply) {
        replies.get(reply.id)?.(reply);
        return;
      }
      const message = decodeMultiplexServerMessage(event.data);
      if (message.type === "sync") {
        Y.applyUpdate(doc, message.update, "server");
        synced.resolve();
      } else if (message.type === "update")
        Y.applyUpdate(doc, message.update, "server");
    });
    socket.send(
      encodeMultiplexClientMessage({
        type: "sync",
        nodeId,
        clientId: doc.clientID,
        vector: Y.encodeStateVector(doc),
      }),
    );
    await synced.promise;
    doc.on("update", (update: Uint8Array, from: unknown) => {
      if (from !== "server")
        socket.send(
          encodeMultiplexClientMessage({ type: "update", nodeId, update }),
        );
    });
    return {
      text: doc.getText("source"),
      compile(options: Partial<CompileMessage> = {}) {
        const message: CompileMessage = {
          type: "compile",
          id: crypto.randomUUID(),
          mainFile: "main.tex",
          clean: false,
          fast: false,
          auto: false,
          ...options,
        };
        const reply = new Promise<CompileReply>((resolve) =>
          replies.set(message.id, resolve),
        );
        socket.send(encodeCompileMessage(message));
        return { id: message.id, reply };
      },
    };
  }
  async function compiles() {
    const response = await mf.dispatchFetch(
      `${origin}/fixture/compiles/${projectId}`,
    );
    return (await response.json()) as CompileRequest[];
  }
  const savedNode = () =>
    db.query.projectNode.findFirst({
      columns: { objectKey: true, sizeBytes: true },
      where: { id: nodeId },
    });

  try {
    const owner = await connect(ownerId);
    const editor = await connect(editorId);
    // The editor's edit, sent but not saved: autosave waits five seconds.
    editor.text.insert(0, "% from the editor\n");
    // It is in the room once the owner sees it.
    const deadline = Date.now() + 10_000;
    while (!owner.text.toString().includes("% from the editor")) {
      assert(Date.now() < deadline, "The editor's edit never arrived");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    owner.text.insert(0, "% from the owner\n");
    const structure = "s".repeat(64);
    const editorVersion = { editorId: crypto.randomUUID(), sequence: 3 };
    const first = owner.compile({ structure, editor: editorVersion });
    assert.deepEqual(await first.reply, {
      type: "compiled",
      id: first.id,
      revision: 1,
    });
    const [request] = await compiles();
    const saved = await savedNode();
    assert(saved?.objectKey);
    const text = owner.text.toString();
    assert(text.includes("% from the editor"), "Both people's edits are in");
    assert(text.includes("% from the owner"));
    const object = await (await mf.getR2Bucket("SOURCES")).get(saved.objectKey);
    assert.equal(await object?.text(), text, "The build reads what was saved");
    assert.deepEqual(
      v.parse(
        v.object({
          id: v.string(),
          userId: v.string(),
          mainFile: v.string(),
          structure: v.optional(v.string()),
          editor: v.optional(v.unknown()),
          saved: v.array(v.unknown()),
        }),
        request,
      ),
      {
        id: first.id,
        userId: ownerId,
        mainFile: "main.tex",
        structure,
        editor: editorVersion,
        saved: [
          {
            nodeId,
            objectKey: saved.objectKey,
            updatedAt: request?.saved?.[0]?.updatedAt,
            sizeBytes: Number(saved.sizeBytes),
          },
        ],
      },
      "The room hands over the versions it saved",
    );
    assert(sourceHashFromKey(saved.objectKey));

    // Nothing unsaved: the room names the version it knows, with its size.
    const second = owner.compile();
    assert.equal((await second.reply).type, "compiled");
    const repeat = (await compiles()).at(-1);
    assert.deepEqual(repeat?.saved, []);
    assert.deepEqual(
      repeat?.known?.find((source) => source.nodeId === nodeId),
      {
        nodeId,
        objectKey: saved.objectKey,
        updatedAt: request?.saved?.[0]?.updatedAt,
        sizeBytes: Number(saved.sizeBytes),
      },
    );
    const unchanged = await savedNode();
    assert.equal(unchanged?.objectKey, saved.objectKey);

    // What the builds answer reaches the tab.
    const limited = owner.compile({ mainFile: "limited.tex" });
    assert.deepEqual(await limited.reply, {
      type: "compile-failed",
      id: limited.id,
      status: 429,
      error: "Limited",
      retryAfter: 10,
    });
    const lost = owner.compile({ mainFile: "lost.tex" });
    assert.deepEqual(
      await lost.reply,
      { type: "compiled", id: lost.id },
      "A lost answer leaves the tab to check the job",
    );

    // Viewers save nothing and build nothing.
    const before = (await compiles()).length;
    const viewer = await connect(viewerId);
    const refused = viewer.compile();
    assert.equal((await refused.reply).type, "compile-failed");
    assert.equal((await compiles()).length, before);
  } finally {
    for (const socket of sockets) socket.close();
  }
}
