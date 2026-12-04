import assert from "node:assert/strict";

import type { Db } from "@texfolia/db";
import { userSettings } from "@texfolia/db/schema";
import { eq } from "drizzle-orm";
import type { Miniflare } from "miniflare";
import * as Y from "yjs";

import {
  decodeMultiplexServerMessage,
  encodeMultiplexClientMessage,
  type MultiplexClientMessage,
  multiplexCollaborationProtocol,
  type MultiplexServerMessage,
} from "#/lib/collaboration/protocol";

async function eventually(
  check: () => Promise<boolean> | boolean,
  label: string,
) {
  const deadline = Date.now() + 12_000;
  while (!(await check())) {
    assert(Date.now() < deadline, label);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

// Each account's settings.json and keybindings.json: Yjs documents in the
// user's own room that their tabs and devices edit together, with the latest
// valid copy in Postgres.
export async function checkAccountSettings({
  mf,
  db,
  origin,
  ownerId,
  editorId,
  cookies,
}: {
  mf: Miniflare;
  db: Db;
  origin: string;
  ownerId: string;
  editorId: string;
  cookies: Map<string, string>;
}) {
  console.log("Checking account settings");
  const sockets: { close(): void }[] = [];
  const request = (cookie: string) =>
    mf.dispatchFetch(
      `${origin}/api/account/settings?protocol=${multiplexCollaborationProtocol}`,
      { headers: { Origin: origin, Upgrade: "websocket", Cookie: cookie } },
    );
  async function connect(userId: string) {
    const response = await request(cookies.get(userId) ?? "");
    assert.equal(response.status, 101, "Account settings did not open");
    const socket = response.webSocket;
    assert(socket);
    socket.accept();
    sockets.push(socket);
    const docs = { settings: new Y.Doc(), keybindings: new Y.Doc() };
    const messages: MultiplexServerMessage[] = [];
    socket.addEventListener("message", (event) => {
      const message = decodeMultiplexServerMessage(event.data);
      messages.push(message);
      if (
        (message.type === "sync" || message.type === "update") &&
        (message.nodeId === "settings" || message.nodeId === "keybindings")
      )
        Y.applyUpdate(docs[message.nodeId], message.update, "server");
    });
    const send = (message: MultiplexClientMessage) =>
      socket.send(encodeMultiplexClientMessage(message));
    for (const [nodeId, doc] of Object.entries(docs)) {
      doc.on("update", (update: Uint8Array, origin: unknown) => {
        if (origin !== "server") send({ type: "update", nodeId, update });
      });
      send({
        type: "sync",
        nodeId,
        clientId: doc.clientID,
        vector: Y.encodeStateVector(doc),
      });
    }
    const text = (id: keyof typeof docs) =>
      docs[id].getText("source").toString();
    await eventually(
      () => text("settings") !== "" && text("keybindings") !== "",
      "Account documents did not sync",
    );
    return { docs, text, send, messages };
  }
  const replace = (doc: Y.Doc, value: string) => {
    const text = doc.getText("source");
    doc.transact(() => {
      text.delete(0, text.length);
      text.insert(0, value);
    });
  };
  const saved = () =>
    db
      .select()
      .from(userSettings)
      .where(eq(userSettings.userId, ownerId))
      .then((rows) => rows[0]);

  try {
    assert.equal((await request("")).status, 401, "Signed-out socket opened");

    const laptop = await connect(ownerId);
    const phone = await connect(ownerId);
    assert.equal(laptop.text("settings"), "{}\n", "New documents start empty");

    // Edits on two devices merge.
    replace(laptop.docs.settings, '{\n  "editor.fontSize": 18\n}\n');
    await eventually(
      () => phone.text("settings").includes("18"),
      "Phone did not receive the laptop's edit",
    );
    const text = phone.docs.settings.getText("source");
    phone.docs.settings.transact(() =>
      text.insert(
        text.toString().indexOf("18") + 2,
        ',\n  "editor.wrapLines": false',
      ),
    );
    replace(laptop.docs.keybindings, '{ "save": ["Mod+K", "S"] }\n');
    await eventually(
      () =>
        laptop.text("settings").includes("wrapLines") &&
        phone.text("keybindings").includes("Mod+K"),
      "Edits did not converge",
    );
    assert.deepEqual(JSON.parse(laptop.text("settings")), {
      "editor.fontSize": 18,
      "editor.wrapLines": false,
    });

    // Saving copies valid documents to Postgres.
    const id = crypto.randomUUID();
    laptop.send({ type: "save", nodeId: "settings", id });
    await eventually(
      () => laptop.messages.some((m) => m.type === "saved" && m.id === id),
      "Save was not acknowledged",
    );
    assert.deepEqual((await saved())?.settings, {
      "editor.fontSize": 18,
      "editor.wrapLines": false,
    });
    await eventually(
      async () =>
        JSON.stringify((await saved())?.keybindings).includes("Mod+K"),
      "Keybindings were not copied after the edit settled",
    );

    // An invalid document stays in the room; Postgres keeps the valid one.
    replace(phone.docs.settings, '{ "editor.fontSize": 99 }\n');
    const invalid = crypto.randomUUID();
    phone.send({ type: "save", nodeId: "settings", id: invalid });
    await eventually(
      () => phone.messages.some((m) => m.type === "saved" && m.id === invalid),
      "Invalid save was not acknowledged",
    );
    assert.equal((await saved())?.settings["editor.fontSize"], 18);

    // A new device gets the merged text; another account has its own room.
    const tablet = await connect(ownerId);
    assert.match(tablet.text("settings"), /99/);
    const other = await connect(editorId);
    assert.equal(other.text("settings"), "{}\n", "Accounts share a room");
  } finally {
    for (const socket of sockets) socket.close();
    await db.delete(userSettings).where(eq(userSettings.userId, ownerId));
    await db.delete(userSettings).where(eq(userSettings.userId, editorId));
  }
}
