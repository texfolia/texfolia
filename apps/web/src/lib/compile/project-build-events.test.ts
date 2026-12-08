import { describe, expect, test } from "bun:test";

import { decodePdfFrame, encodePdfFrame } from "./pdf-frame";
import { type BuildEvent, ProjectBuildEvents } from "./project-build-events";

class FakeSocket {
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent<unknown>) => void) | null = null;
  onclose: ((event?: { code?: number }) => void) | null = null;

  open() {
    this.readyState = 1;
    this.onopen?.();
  }

  receive(data: unknown) {
    this.onmessage?.({ data } as MessageEvent<unknown>);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close(code = 1000) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

describe("ProjectBuildEvents", () => {
  test("delivers a pushed PDF from a binary frame", () => {
    const sockets: FakeSocket[] = [];
    const received: BuildEvent[] = [];
    const events = new ProjectBuildEvents("project-1", undefined, () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket as unknown as WebSocket;
    });
    events.subscribe((event) => received.push(event));
    const socket = sockets[0];

    expect((socket as unknown as WebSocket).binaryType).toBe("arraybuffer");

    socket?.open();
    const bytes = new TextEncoder().encode("%PDF-1.5 body");
    const frame = encodePdfFrame({ key: "k", sha256: "a".repeat(64), bytes });
    socket?.receive(frame.buffer);
    // Malformed frames are ignored.
    socket?.receive(new Uint8Array([0, 0, 0, 99, 1]).buffer);

    const pdfs = received.filter((event) => event.kind === "pdf");

    expect(pdfs).toHaveLength(1);
    expect(pdfs[0]?.pdf.key).toBe("k");
    expect(pdfs[0]?.pdf.sha256).toBe("a".repeat(64));
    expect(new TextDecoder().decode(pdfs[0]?.pdf.bytes)).toBe("%PDF-1.5 body");

    events.close();
  });

  test("PDF frames round-trip without a hash and reject other headers", () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const decoded = decodePdfFrame(encodePdfFrame({ key: "k", bytes }).buffer);

    expect(decoded?.key).toBe("k");
    expect(decoded?.sha256).toBeUndefined();
    expect([...(decoded?.bytes ?? [])]).toEqual([1, 2, 3]);

    const header = new TextEncoder().encode('{"type":"other","key":"k"}');
    const other = new Uint8Array(4 + header.byteLength);
    new DataView(other.buffer).setUint32(0, header.byteLength);
    other.set(header, 4);

    expect(decodePdfFrame(other.buffer)).toBeNull();
  });

  test("delivers monotonic metadata events alongside build snapshots", () => {
    const sockets: FakeSocket[] = [];
    const snapshots: number[] = [];
    const received: BuildEvent[] = [];
    const events = new ProjectBuildEvents(
      "project-1",
      (snapshot) => snapshots.push(snapshot.revision),
      () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket as unknown as WebSocket;
      },
    );
    events.subscribe((event) => received.push(event));

    const socket = sockets[0];

    expect(socket).toBeDefined();

    socket?.open();
    socket?.receive(
      JSON.stringify({
        revision: 1,
        current: null,
        latestBuild: null,
        stale: false,
        artifacts: null,
      }),
    );
    socket?.receive(JSON.stringify({ type: "metadata", version: 3 }));
    // Duplicate and older versions are ignored.
    socket?.receive(JSON.stringify({ type: "metadata", version: 3 }));
    socket?.receive(JSON.stringify({ type: "metadata", version: 2 }));
    socket?.receive(JSON.stringify({ type: "metadata", version: 4 }));

    expect(snapshots).toEqual([1]);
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
  });

  test("emits access-revoked on close code 1008 and reconnected after reconnect", async () => {
    const sockets: FakeSocket[] = [];
    const received: BuildEvent["kind"][] = [];
    const events = new ProjectBuildEvents(
      "project-2",
      undefined,
      () => {
        const socket = new FakeSocket();
        sockets.push(socket);
        return socket as unknown as WebSocket;
      },
      () => 5,
    );
    events.subscribe((event) => received.push(event.kind));

    const first = sockets[0];
    first?.open();

    expect(received).toEqual([]);

    // Policy violation close notifies listeners that access was revoked.
    first?.close(1008);

    expect(received).toEqual(["access-revoked", "disconnected"]);

    // Wait for automatic reconnect to open a second socket.
    await Bun.sleep(25);
    const second = sockets[1];

    expect(second).toBeDefined();

    second?.open();

    expect(received).toEqual(["access-revoked", "disconnected", "reconnected"]);

    // Normal close does not emit access-revoked.
    second?.close(1006);

    expect(received).toEqual([
      "access-revoked",
      "disconnected",
      "reconnected",
      "disconnected",
    ]);

    events.close();
  });

  test("delivers single-thread comment push events without triggering metadata refresh", () => {
    const sockets: FakeSocket[] = [];
    const received: BuildEvent[] = [];
    const events = new ProjectBuildEvents("project-3", undefined, () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket as unknown as WebSocket;
    });
    events.subscribe((event) => received.push(event));

    const socket = sockets[0];
    socket?.open();
    socket?.receive(JSON.stringify({ type: "comment", threadId: "thread-1" }));
    socket?.receive(JSON.stringify({ type: "comment", threadId: "thread-2" }));

    expect(received).toEqual([
      { kind: "comment", threadId: "thread-1" },
      { kind: "comment", threadId: "thread-2" },
    ]);

    // Comment events are not replayed to late subscribers.
    const late: BuildEvent[] = [];
    events.subscribe((event) => late.push(event));

    expect(late).toEqual([]);

    events.close();
  });

  test("preserves single-file source metadata updates on metadata events", () => {
    const sockets: FakeSocket[] = [];
    const received: BuildEvent[] = [];
    const events = new ProjectBuildEvents("project-4", undefined, () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket as unknown as WebSocket;
    });
    events.subscribe((event) => received.push(event));

    const socket = sockets[0];
    socket?.open();
    const source = {
      nodeId: "node-1",
      objectKey: "projects/project-4/sources/abc",
      updatedAt: 1_700_000_000_000,
    };
    socket?.receive(JSON.stringify({ type: "metadata", version: 5, source }));

    expect(received).toEqual([{ kind: "metadata", version: 5, source }]);

    events.close();
  });
});
