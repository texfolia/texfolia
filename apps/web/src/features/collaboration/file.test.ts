import { afterAll, beforeAll, expect, test } from "bun:test";

import * as encoding from "lib0/encoding";
import { writeSyncStep2 } from "y-protocols/sync";
import * as Y from "yjs";

import { CollaborativeFile } from "./file";

const sockets: FakeSocket[] = [];
class FakeSocket extends EventTarget {
  OPEN = 1;
  static OPEN = 1;
  static CLOSED = 3;
  readyState = 1;
  binaryType = "";
  url: string;
  sent: unknown[] = [];
  constructor(url: string | URL) {
    super();
    this.url = String(url);
    sockets.push(this);
  }
  send(data: unknown) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
  }
}

const names = ["window", "WebSocket"] as const;
const originals = names.map((name) =>
  Object.getOwnPropertyDescriptor(globalThis, name),
);

beforeAll(() => {
  const window = Object.assign(new EventTarget(), {
    location: { href: "http://localhost/" },
  });
  for (const [name, value] of [
    ["window", window],
    ["WebSocket", FakeSocket],
  ] as const)
    Object.defineProperty(globalThis, name, {
      value,
      configurable: true,
      writable: true,
    });
});

afterAll(() => {
  for (const [index, name] of names.entries()) {
    const original = originals[index];
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  }
});

async function open(changes: string[] = []) {
  const file = new CollaborativeFile({
    projectId: "project",
    nodeId: "node",
    userId: "user",
    canWrite: true,
    onChange: (value) => changes.push(value),
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const socket = sockets.at(-1)!;
  const server = new Y.Doc();
  server.getText("source").insert(0, "text");
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 0);
  writeSyncStep2(encoder, server);
  function sync() {
    socket.dispatchEvent(new Event("open"));
    socket.dispatchEvent(
      new MessageEvent("message", {
        data: '__YPS:{"type":"access","dirty":false,"objectKey":null,"canWrite":true,"user":{"name":"User","color":"#123456"}}',
      }),
    );
    socket.dispatchEvent(
      new MessageEvent("message", {
        data: encoding.toUint8Array(encoder).buffer,
      }),
    );
  }
  return { file, socket, sync };
}

test("destroying a file rejects what waits for it at once", async () => {
  const { file } = await open();
  const ready = file.whenReady();
  const connected = file.whenConnected();
  file.destroy();

  await expect(ready).rejects.toThrow("This file was closed.");
  await expect(connected).rejects.toThrow("This file was closed.");
  await expect(file.whenReady()).rejects.toThrow("This file was closed.");
});

test("deleting a file rejects what waits for it at once", async () => {
  const { file } = await open();
  const ready = file.whenReady();
  file.retire();

  await expect(ready).rejects.toThrow("This file was deleted.");

  file.destroy();
});

test("nothing a destroyed file's socket delivers reaches it", async () => {
  const changes: string[] = [];
  const { file, socket, sync } = await open(changes);
  file.destroy();
  file.destroy();

  expect(socket.readyState).toBe(3);

  const status = file.getStatus();
  sync();

  expect(changes).toEqual([]);
  expect(file.getStatus()).toBe(status);
});

test("a destroyed file is neither connected nor writable", async () => {
  const changes: string[] = [];
  const { file, sync } = await open(changes);
  sync();

  expect(changes).toEqual(["text"]);

  await file.whenConnected();
  file.destroy();

  expect(file.getStatus()).toMatchObject({ connected: false, canWrite: false });
  await expect(file.whenConnected()).rejects.toThrow("This file was closed.");
  await expect(file.save()).rejects.toThrow();
});

test("the provider scopes sync to a file and sends edits before save", async () => {
  const { file, socket, sync } = await open();
  sync();

  expect(new URL(socket.url).searchParams.get("nodeId")).toBe("node");
  expect(new URL(socket.url).searchParams.get("clientId")).toBe(
    String(file.doc.clientID),
  );
  expect(socket.sent[0]).toEqual(new Uint8Array([0, 0, 1, 0]));

  file.text.insert(0, "new ");
  const pending = file.save();

  expect((socket.sent.at(-2) as Uint8Array).slice(0, 2)).toEqual(
    new Uint8Array([0, 2]),
  );
  expect(socket.sent.at(-1)).toMatch(/^__YPS:.*"save"/);

  file.destroy();

  await expect(pending).rejects.toThrow("Project closed");
});
