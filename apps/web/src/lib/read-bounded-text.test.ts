import { expect, test } from "bun:test";

import { readBoundedText } from "./read-bounded-text";

test("decodes characters split across chunks at the byte limit", async () => {
  const bytes = new TextEncoder().encode("aé");
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, 2));
      controller.enqueue(bytes.slice(2));
      controller.close();
    },
  });

  expect(await readBoundedText(body, 3)).toBe("aé");
});

test("cancels a body that exceeds the byte limit", async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(3));
      controller.enqueue(new Uint8Array(1));
    },
    cancel() {
      cancelled = true;
    },
  });

  expect(await readBoundedText(body, 3)).toBeNull();
  expect(cancelled).toBe(true);
});
