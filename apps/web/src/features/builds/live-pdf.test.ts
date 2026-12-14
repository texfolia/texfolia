import { expect, test } from "bun:test";

import { maxPdfBytes } from "~/features/builds/build-schema";

import { LivePdf } from "./live-pdf";

const chunk = (size: number, value: number) => new Uint8Array(size).fill(value);
const join = (chunks: Uint8Array[]) => new Uint8Array(Buffer.concat(chunks));
const collect = async (body: ReadableStream<Uint8Array>) =>
  new Uint8Array(await new Response(body).arrayBuffer());

test("viewers that keep up receive each chunk as it arrives", async () => {
  const chunks = [chunk(100, 1), chunk(200, 2), chunk(300, 3)];
  const live = new LivePdf();
  const views = [collect(live.read()), collect(live.read())];
  for (const part of chunks) {
    const reused = part.slice();
    live.write(reused);
    // The archive reuses its buffers.
    reused.fill(0);
    await Bun.sleep(0);
  }
  live.complete();
  for (const view of views) expect(await view).toEqual(join(chunks));
});

test("a viewer that joins mid-stream gets the bytes it missed, then the rest live", async () => {
  const live = new LivePdf();
  live.write(chunk(500, 1));
  live.write(chunk(500, 2));
  const reader = live.read().getReader();
  const received: Uint8Array[] = [];
  for (let index = 0; index < 2; index++)
    received.push((await reader.read()).value!);

  expect(join(received)).toEqual(join([chunk(500, 1), chunk(500, 2)]));

  // The tail has not arrived, so the viewer waits for it.
  const tail = reader.read();
  live.write(chunk(500, 3));
  received.push((await tail).value!);
  live.complete();

  expect((await reader.read()).done).toBe(true);
  expect(join(received)).toEqual(
    join([chunk(500, 1), chunk(500, 2), chunk(500, 3)]),
  );
});

test("a viewer that joins after the PDF completed reads it all from memory", async () => {
  const live = new LivePdf();
  live.write(chunk(500, 7));
  live.complete();

  expect(await collect(live.read())).toEqual(chunk(500, 7));
});

test("a slow viewer still gets the whole PDF", async () => {
  const chunks = Array.from({ length: 80 }, (_, index) =>
    chunk(64 * 1024, index),
  );
  const live = new LivePdf();
  const reader = live.read().getReader();
  const first = reader.read();
  for (const part of chunks) live.write(part);
  live.complete();
  const received = [(await first).value!];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    received.push(value);
  }

  expect(join(received)).toEqual(join(chunks));
});

test("a PDF cut short or over the size limit errors its viewers instead of ending", async () => {
  const cut = new LivePdf();
  const early = collect(cut.read());
  cut.write(chunk(10, 1));
  const viewers = Promise.allSettled([early, collect(cut.read())]);
  cut.fail(new Error("Truncated archive"));

  expect((await viewers).map(({ status }) => status)).toEqual([
    "rejected",
    "rejected",
  ]);
  await expect(collect(cut.read())).rejects.toThrow("Truncated archive");

  const large = new LivePdf();
  const viewer = collect(large.read());
  large.write(new Uint8Array(maxPdfBytes));
  large.write(chunk(1, 1));
  large.complete();

  await expect(viewer).rejects.toThrow("exceeds");
});

test("a viewer that leaves does not block the others", async () => {
  const live = new LivePdf();
  const leaving = live.read().getReader();
  const pending = leaving.read();
  const staying = collect(live.read());
  await leaving.cancel();

  expect((await pending).done).toBe(true);

  live.write(chunk(10, 1));
  live.write(chunk(10, 2));
  live.complete();

  expect(await staying).toEqual(join([chunk(10, 1), chunk(10, 2)]));
});

test("the whole PDF is readable as bytes only once it completed", () => {
  const live = new LivePdf();
  live.write(chunk(3, 1));

  expect(live.bytes()).toBeNull();

  live.write(chunk(2, 2));
  live.complete();

  expect(live.size).toBe(5);
  expect(live.bytes()).toEqual(join([chunk(3, 1), chunk(2, 2)]));
});
