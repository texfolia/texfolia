import { describe, expect, test } from "bun:test";

import * as Y from "yjs";

import {
  applyLocalUpdate,
  encodeLocalState,
  getOrCreateLocalRoom,
  touchPeer,
} from "./collaboration";
import {
  buildNodePaths,
  canComment,
  canManage,
  canWrite,
  pickMainFile,
  sha256Hex,
  strongerRole,
} from "./projects";

describe("project roles and paths", () => {
  test("enforces role capabilities", () => {
    expect(canWrite("owner")).toBe(true);
    expect(canWrite("editor")).toBe(true);
    expect(canWrite("reviewer")).toBe(false);
    expect(canWrite("viewer")).toBe(false);
    expect(canComment("reviewer")).toBe(true);
    expect(canComment("viewer")).toBe(false);
    expect(canManage("owner")).toBe(true);
    expect(canManage("editor")).toBe(false);
    expect(strongerRole("viewer", "editor")).toBe("editor");
    expect(strongerRole("owner", "reviewer")).toBe("owner");
  });

  test("builds nested node paths and picks main.tex", () => {
    const now = new Date();
    const nodes = buildNodePaths([
      {
        id: "folder-1",
        projectId: "p1",
        parentId: null,
        name: "sections",
        kind: "folder",
        objectKey: null,
        sizeBytes: 0n,
        updatedAt: now,
      },
      {
        id: "file-2",
        projectId: "p1",
        parentId: "folder-1",
        name: "intro.tex",
        kind: "text",
        objectKey: "k2",
        sizeBytes: 42n,
        updatedAt: now,
      },
      {
        id: "file-1",
        projectId: "p1",
        parentId: null,
        name: "main.tex",
        kind: "text",
        objectKey: "k1",
        sizeBytes: 120n,
        updatedAt: now,
      },
    ]);

    expect(nodes.map((n) => n.path)).toEqual([
      "sections",
      "main.tex",
      "sections/intro.tex",
    ]);
    expect(pickMainFile(nodes)?.path).toBe("main.tex");
    expect(pickMainFile(nodes, "sections/intro.tex")?.path).toBe(
      "sections/intro.tex",
    );
  });

  test("computes deterministic SHA-256 hex digests", async () => {
    const h1 = await sha256Hex("hello texfolia");
    const h2 = await sha256Hex("hello texfolia");
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });
});

describe("two-session Yjs collaboration room", () => {
  test("converges edits between two independent Y.Doc clients", () => {
    const projectId = `proj-${crypto.randomUUID()}`;
    const nodeId = `node-${crypto.randomUUID()}`;
    const initial = encodeLocalState(projectId, nodeId, "\\section{Intro}\n");

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    Y.applyUpdate(docA, initial);
    Y.applyUpdate(docB, initial);

    const updatesForB: Uint8Array[] = [];
    const room = getOrCreateLocalRoom(projectId, nodeId);
    const listener = (u: Uint8Array) => updatesForB.push(u);
    room.listeners.add(listener);

    docA.on("update", (u) => applyLocalUpdate(projectId, nodeId, u));
    docA
      .getText("content")
      .insert(docA.getText("content").length, "Hello from A.\n");

    for (const u of updatesForB) Y.applyUpdate(docB, u);
    expect(docB.getText("content").toString()).toBe(
      "\\section{Intro}\nHello from A.\n",
    );

    const peersA = touchPeer(projectId, nodeId, "client-a", {
      userId: "u1",
      name: "Alice",
      color: "#2563eb",
    });
    const peersB = touchPeer(projectId, nodeId, "client-b", {
      userId: "u2",
      name: "Bob",
      color: "#16a34a",
    });
    expect(peersA.length).toBe(1);
    expect(peersB.length).toBe(2);
    room.listeners.delete(listener);
  });

  test("merges offline edits cleanly when a disconnected client reconnects", () => {
    const projectId = `proj-${crypto.randomUUID()}`;
    const nodeId = `node-${crypto.randomUUID()}`;
    const initial = encodeLocalState(projectId, nodeId, "Title\nBody\n");

    const docA = new Y.Doc();
    const docB = new Y.Doc();
    Y.applyUpdate(docA, initial);
    Y.applyUpdate(docB, initial);

    // Client B goes offline; Client A continues editing the room.
    docA.on("update", (u) => applyLocalUpdate(projectId, nodeId, u));
    docA.getText("content").insert(docA.getText("content").length, "Online\n");

    // Client B edits offline at the start of the document.
    const offlineUpdates: Uint8Array[] = [];
    docB.on("update", (u) => offlineUpdates.push(u));
    docB.getText("content").insert(0, "Offline\n");

    // Client B reconnects: sends buffered offline updates and pulls room state.
    let mergedRoomState = encodeLocalState(projectId, nodeId);
    for (const u of offlineUpdates) {
      mergedRoomState = applyLocalUpdate(projectId, nodeId, u);
    }
    Y.applyUpdate(docA, mergedRoomState);
    Y.applyUpdate(docB, mergedRoomState);

    const expected = "Offline\nTitle\nBody\nOnline\n";
    expect(docA.getText("content").toString()).toBe(expected);
    expect(docB.getText("content").toString()).toBe(expected);
  });
});
