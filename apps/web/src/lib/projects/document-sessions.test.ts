import { expect, test } from "bun:test";

import { Store } from "@tanstack/react-store";

import type { CollabSession } from "#lib/editor/collab-session.ts";

import { DocumentSessions } from "./document-sessions.ts";

function workspaceWith(kept: number) {
  const connected: string[] = [];
  const closed: string[] = [];
  const delivery = Promise.withResolvers<void>();
  const documents = new DocumentSessions({
    connect: (nodeId) => {
      connected.push(nodeId);
      return {
        status: new Store({ ready: true, conflicted: false, revoked: false }),
        awareness: { setLocalStateField() {} },
        flush: () => delivery.promise,
        close: () => delivery.promise,
      } as unknown as CollabSession;
    },
    onClose: (nodeId) => closed.push(nodeId),
  });
  documents.keep(kept);
  return {
    documents,
    connected,
    closed,
    deliver: delivery.resolve,
    visit(...nodeIds: string[]) {
      for (const nodeId of nodeIds) {
        documents.open(nodeId, true);
        documents.release(nodeId);
      }
    },
  };
}

test("going back to a file goes on with its session, until others replace it", async () => {
  const { documents, connected, closed, deliver, visit } = workspaceWith(2);
  deliver();
  visit("a", "b", "a", "c");
  await Bun.sleep(0);
  expect(connected).toEqual(["a", "b", "c"]);
  expect(closed).toEqual(["b"]);
  expect(documents.find("a", true)).toBeDefined();
  expect(documents.find("b", true)).toBeUndefined();
});

test("a file on screen stays connected, however many others close", async () => {
  const { documents, closed, deliver, visit } = workspaceWith(1);
  deliver();
  const shown = documents.open("shown", true);
  visit("a", "b", "c");
  await Bun.sleep(0);
  expect(closed).toEqual(["a", "b"]);
  expect(documents.find("shown", true)).toBe(shown);
});

test("someone whose access changed starts over", async () => {
  const { documents, connected, closed, deliver, visit } = workspaceWith(2);
  deliver();
  visit("a");
  const readOnly = documents.open("a", false);
  await Bun.sleep(0);
  expect(connected).toEqual(["a", "a"]);
  expect(documents.find("a", false)).toBe(readOnly);
  expect(closed).toEqual([]);

  documents.release("a");
  readOnly.status.setState((status) => ({ ...status, revoked: true }));
  expect(documents.find("a", false)).toBeUndefined();
  await Bun.sleep(0);
  expect(closed).toEqual(["a"]);
});

test("saving waits for the edits of files that are closing", async () => {
  const { documents, deliver, visit } = workspaceWith(0);
  visit("a");
  await Bun.sleep(0);
  let saved = false;
  const flushed = documents.flush().then(() => (saved = true));
  await Bun.sleep(0);
  expect(saved).toBe(false);
  deliver();
  await flushed;
  await Bun.sleep(0);
  expect(await documents.flush()).toBeUndefined();
});
