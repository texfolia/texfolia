import { expect, test } from "bun:test";
import { crc32 as referenceCrc32 } from "node:zlib";

import { type Entry, fromBufferPromise } from "yauzl";

import { crc32, createZip, zipStream } from "./zip";

/**
 * Reads an archive with yauzl, a reader independent of ours, and checks each
 * entry's checksum as `unzip -t` does. Without `contents`, only names.
 */
async function readZip(archive: Uint8Array, { contents = true } = {}) {
  const zip = await fromBufferPromise(Buffer.from(archive), {
    lazyEntries: true,
    validateEntrySizes: true,
  });
  const files = new Map<string, Uint8Array>();
  await new Promise<void>((resolve, reject) => {
    zip.on("error", reject);
    zip.on("end", resolve);
    zip.on("entry", (entry: Entry) => {
      void (async () => {
        let data = new Uint8Array();
        if (contents) {
          const chunks: Buffer[] = [];
          for await (const chunk of await zip.openReadStreamPromise(entry))
            chunks.push(chunk as Buffer);
          data = new Uint8Array(Buffer.concat(chunks));

          expect(referenceCrc32(data)).toBe(entry.crc32);
        }
        files.set(entry.fileName, data);
        zip.readEntry();
      })().catch(reject);
    });
    zip.readEntry();
  });
  return files;
}

test("standard ZIP readers recover Unicode paths and binary build files without changing bytes", async () => {
  const archive = await createZip([
    { path: "chapters/é.tex", blob: new Blob(["\\section{Hello}"]) },
    {
      path: "out/custom.bin",
      blob: new Blob([new Uint8Array([0, 1, 2, 255])]),
    },
  ]);
  const files = await readZip(new Uint8Array(await archive.arrayBuffer()));

  expect([...files.keys()]).toEqual(["chapters/é.tex", "out/custom.bin"]);
  expect(new TextDecoder().decode(files.get("chapters/é.tex"))).toBe(
    "\\section{Hello}",
  );
  expect([...(files.get("out/custom.bin") ?? [])]).toEqual([0, 1, 2, 255]);
});

test("archives past the 16-bit entry count use ZIP64", async () => {
  const count = 70_000;
  async function* entries() {
    for (let index = 0; index < count; index++)
      yield { path: `${index}`, open: async () => new Uint8Array() };
  }
  const archive = await new Response(zipStream(entries())).arrayBuffer();
  const names = [
    ...(await readZip(new Uint8Array(archive), { contents: false })).keys(),
  ];

  expect(names).toHaveLength(count);
  expect(names.at(-1)).toBe(`${count - 1}`);
});

test("checksums match zlib", () => {
  expect(crc32(new Uint8Array())).toBe(0);

  for (const size of [1, 3, 255, 4096, 65_536]) {
    const data = crypto.getRandomValues(new Uint8Array(size));

    expect(crc32(data)).toBe(referenceCrc32(data));
  }
});

test("entries are opened one at a time as the archive is read", async () => {
  const opened: number[] = [];
  const size = 100_000;
  const reader = zipStream(
    Array.from({ length: 50 }, (_, index) => ({
      path: `${index}.bin`,
      open: async () => {
        opened.push(index);
        return new Uint8Array(size);
      },
    })),
  ).getReader();
  let read = 0;
  while (read < size * 3) read += (await reader.read()).value!.byteLength;
  await Bun.sleep(5);

  expect(opened.length).toBeLessThanOrEqual(6);

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    read += value.byteLength;
  }

  expect(opened).toHaveLength(50);
  expect(read).toBeGreaterThan(50 * size);
});

test("a source that cannot be opened fails the archive instead of shortening it", async () => {
  const archive = zipStream([
    { path: "a", open: async () => new Uint8Array(10) },
    {
      path: "b",
      open: async () => {
        throw new Error("missing");
      },
    },
  ]);

  await expect(new Response(archive).arrayBuffer()).rejects.toThrow();
});

test("cancelling an archive stops opening entries", async () => {
  let opened = 0;
  const archive = zipStream(
    Array.from({ length: 50 }, (_, index) => ({
      path: `${index}`,
      open: async () => {
        opened++;
        return new Uint8Array(10);
      },
    })),
  );
  const reader = archive.getReader();
  await reader.read();
  await reader.cancel();
  await Bun.sleep(5);

  expect(opened).toBeLessThan(10);
});
