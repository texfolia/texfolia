import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { CollaborationConnection } from "#/features/collaboration/connection";
import {
  encodeMultiplexServerMessage,
  projectEventsRequest,
} from "#/features/collaboration/protocol";

import { decodePdfFrame, encodePdfFrame } from "./pdf-frame";
import { type BuildEvent, ProjectBuildEvents } from "./project-build-events";

const sockets: FakeSocket[] = [];
class FakeSocket {
  static OPEN = 1;
  static CLOSED = 3;
  readyState = 0;
  binaryType = "";
  url: string;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(url: string | URL) {
    this.url = String(url);
    sockets.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(data: unknown) {
    this.onmessage?.({ data });
  }
  send(data: unknown) {
    this.sent.push(data);
  }
  // A close the server started, or the network.
  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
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

function listen(onSnapshot?: (revision: number) => void) {
  const before = sockets.length;
  const connection = new CollaborationConnection(crypto.randomUUID());
  const events = new ProjectBuildEvents(connection, (snapshot) =>
    onSnapshot?.(snapshot.revision),
  );
  const received: BuildEvent[] = [];
  events.subscribe((event) => received.push(event));

  expect(sockets.length - before).toBe(1);

  const socket = sockets.at(-1)!;
  socket.open();
  return { connection, events, received, socket };
}

const snapshot = (revision: number) =>
  JSON.stringify({
    type: "build",
    snapshot: {
      revision,
      current: null,
      latestBuild: null,
      stale: false,
      artifacts: null,
    },
  });

describe("ProjectBuildEvents", () => {
  test("listening opens the project's socket and asks for the current state", () => {
    const { connection, events, socket } = listen();

    expect(socket.url).toContain("/api/collaboration/");
    expect(socket.binaryType).toBe("arraybuffer");
    expect(socket.sent).toEqual([projectEventsRequest]);

    // A second listener on the open socket asks again, for itself.
    const late = new ProjectBuildEvents(connection);

    expect(socket.sent).toEqual([projectEventsRequest, projectEventsRequest]);

    // Listening keeps the socket open until the last listener stops.
    events.close();

    expect(socket.readyState).toBe(1);

    late.close();

    expect(socket.readyState).toBe(3);

    connection.destroy();
  });

  test("delivers a pushed PDF from a binary frame", () => {
    const { connection, events, received, socket } = listen();
    const bytes = new TextEncoder().encode("%PDF-1.5 body");
    const frame = encodePdfFrame({ key: "k", sha256: "a".repeat(64), bytes });
    socket.receive(frame.slice().buffer);
    // Malformed frames are ignored.
    socket.receive(new Uint8Array([3, 0, 0, 0, 99, 1]).buffer);

    const pdfs = received.filter((event) => event.kind === "pdf");

    expect(pdfs).toHaveLength(1);
    expect(pdfs[0]?.pdf.key).toBe("k");
    expect(pdfs[0]?.pdf.sha256).toBe("a".repeat(64));
    expect(new TextDecoder().decode(pdfs[0]?.pdf.bytes)).toBe("%PDF-1.5 body");

    events.close();
    connection.destroy();
  });

  test("PDF frames round-trip without a hash and reject other headers", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const decoded = decodePdfFrame(
      encodePdfFrame({ key: "k", bytes }).slice().buffer,
    );

    expect(decoded?.key).toBe("k");
    expect(decoded?.sha256).toBeUndefined();
    expect([...(decoded?.bytes ?? [])]).toEqual([1, 2, 3]);

    const header = new TextEncoder().encode('{"type":"other","key":"k"}');
    const other = new Uint8Array(5 + header.byteLength);
    other[0] = 3;
    new DataView(other.buffer).setUint32(1, header.byteLength);
    other.set(header, 5);

    expect(decodePdfFrame(other.buffer)).toBeNull();
  });

  test("documents' messages and events share the socket without mixing", () => {
    const { connection, events, received, socket } = listen();
    const messages: string[] = [];
    const channel = connection.attach("node", {
      onOpen: () => {},
      onMessage: (message) => messages.push(message.type),
      onDisconnect: () => {},
    });
    socket.receive(snapshot(1));
    socket.receive(
      encodeMultiplexServerMessage({ type: "people", people: [] }),
    );

    expect(received.map((event) => event.kind)).toEqual(["snapshot"]);
    expect(messages).toEqual(["people"]);

    channel.detach();
    events.close();
    connection.destroy();
  });

  test("delivers monotonic metadata events alongside build snapshots", () => {
    const snapshots: number[] = [];
    const { connection, events, received, socket } = listen((revision) =>
      snapshots.push(revision),
    );
    socket.receive(snapshot(2));
    // An older snapshot, as when opening events arrive after a newer one.
    socket.receive(snapshot(1));
    socket.receive(JSON.stringify({ type: "metadata", version: 3 }));
    // Duplicate and older versions are ignored.
    socket.receive(JSON.stringify({ type: "metadata", version: 3 }));
    socket.receive(JSON.stringify({ type: "metadata", version: 2 }));
    socket.receive(JSON.stringify({ type: "metadata", version: 4 }));

    expect(snapshots).toEqual([2]);
    expect(
      received
        .filter((event) => event.kind === "metadata")
        .map((event) => event.version),
    ).toEqual([3, 4]);

    // Late subscribers receive the latest snapshot and metadata version.
    const late: BuildEvent[] = [];
    events.subscribe((event) => late.push(event));

    expect(late.map((event) => event.kind)).toEqual(["snapshot", "metadata"]);

    events.close();
    connection.destroy();
  });

  test("emits access-revoked on close code 1008 and reconnected after reconnect", async () => {
    const { connection, events, socket } = listen();
    const received: BuildEvent["kind"][] = [];
    events.subscribe((event) => received.push(event.kind));

    expect(received).toEqual([]);

    // Policy violation close notifies listeners that access was revoked.
    socket.drop(1008);

    expect(received).toEqual(["access-revoked", "disconnected"]);

    // The connection reconnects after a short, jittered delay.
    while (sockets.at(-1) === socket) await Bun.sleep(25);
    const second = sockets.at(-1)!;
    second.open();

    expect(received).toEqual(["access-revoked", "disconnected", "reconnected"]);
    expect(second.sent).toEqual([projectEventsRequest]);

    // Normal close does not emit access-revoked.
    second.drop(1006);

    expect(received).toEqual([
      "access-revoked",
      "disconnected",
      "reconnected",
      "disconnected",
    ]);

    events.close();
    connection.destroy();
  });

  test("delivers single-thread comment push events without triggering metadata refresh", () => {
    const { connection, events, received, socket } = listen();
    socket.receive(JSON.stringify({ type: "comment", threadId: "thread-1" }));
    socket.receive(JSON.stringify({ type: "comment", threadId: "thread-2" }));

    expect(received).toEqual([
      { kind: "comment", threadId: "thread-1" },
      { kind: "comment", threadId: "thread-2" },
    ]);

    // Comment events are not replayed to late subscribers.
    const late: BuildEvent[] = [];
    events.subscribe((event) => late.push(event));

    expect(late).toEqual([]);

    events.close();
    connection.destroy();
  });

  test("preserves single-file source metadata updates on metadata events", () => {
    const { connection, events, received, socket } = listen();
    const source = {
      nodeId: "node-1",
      objectKey: "projects/project-4/sources/abc",
      updatedAt: 1_700_000_000_000,
    };
    socket.receive(JSON.stringify({ type: "metadata", version: 5, source }));

    expect(received).toEqual([{ kind: "metadata", version: 5, source }]);

    events.close();
    connection.destroy();
  });
});
