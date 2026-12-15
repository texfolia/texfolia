import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { CollaborationConnection } from "~/features/collaboration/connection";
import { projectEventsRequest } from "~/features/collaboration/protocol";

import { decodePdfFrame, encodePdfFrame } from "./pdf-frame";
import { type BuildEvent, ProjectBuildEvents } from "./project-build-events";

const sockets: FakeSocket[] = [];
class FakeSocket extends EventTarget {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = 0;
  binaryType = "";
  url: string;
  sent: unknown[] = [];
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  constructor(url: string | URL) {
    super();
    this.url = String(url);
    sockets.push(this);
  }
  open() {
    this.readyState = 1;
    const event = new Event("open");
    this.onopen?.(event);
    this.dispatchEvent(event);
  }
  receive(data: unknown) {
    const event = new MessageEvent("message", { data });
    this.onmessage?.(event);
    this.dispatchEvent(event);
  }
  send(data: unknown) {
    this.sent.push(data);
  }
  // A close the server started, or the network.
  drop(code: number) {
    this.readyState = 3;
    const event = Object.assign(new Event("close"), {
      code,
      reason: "",
      wasClean: false,
    }) as CloseEvent;
    this.onclose?.(event);
    this.dispatchEvent(event);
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

async function listen(onSnapshot?: (revision: number) => void) {
  const before = sockets.length;
  const connection = new CollaborationConnection(crypto.randomUUID());
  const events = new ProjectBuildEvents(connection, (snapshot) =>
    onSnapshot?.(snapshot.revision),
  );
  const received: BuildEvent[] = [];
  events.subscribe((event) => received.push(event));

  while (sockets.length === before) await Bun.sleep(1);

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
  test("listening opens the project's socket and asks for the current state", async () => {
    const { connection, events, socket } = await listen();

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

  test("delivers a pushed PDF from a binary frame", async () => {
    const { connection, events, received, socket } = await listen();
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

  test("file controls cannot be mistaken for build events", async () => {
    const { connection, events, received, socket } = await listen();
    socket.receive(snapshot(1));
    socket.receive('__YPS:{"type":"people","people":[]}');

    expect(received.map((event) => event.kind)).toEqual(["snapshot"]);

    events.close();
    connection.destroy();
  });

  test("delivers monotonic metadata events alongside build snapshots", async () => {
    const snapshots: number[] = [];
    const { connection, events, received, socket } = await listen((revision) =>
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
    const { connection, events, socket } = await listen();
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

  test("preserves single-file source metadata updates on metadata events", async () => {
    const { connection, events, received, socket } = await listen();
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
