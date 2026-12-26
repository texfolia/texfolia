import { describe, expect, test } from "bun:test";

import { resolveInput } from "../test/cli.ts";
import {
  parseSyncTex,
  readSyncTex,
  type SyncTex,
  SyncTexError,
} from "./index.js";

const gzip = new Uint8Array(
  await Bun.file(
    new URL(
      "../test/fixtures/project/generated/xelatex.synctex.gz",
      import.meta.url,
    ),
  ).arrayBuffer(),
);
const text = new TextDecoder().decode(Bun.gunzipSync(gzip));
const bytes = new TextEncoder().encode(text);

// Every answer the file gives, to compare two readings of it.
function answers(synctex: SyncTex) {
  const forward = synctex.files.flatMap((path) =>
    Array.from({ length: 40 }, (_, line) => synctex.forward(path, line + 1)),
  );
  const inverse = synctex.pages.flatMap((page) =>
    Array.from({ length: 200 }, (_, i) =>
      synctex.inverse(page, 50 + (i % 20) * 25, 50 + Math.floor(i / 20) * 70),
    ),
  );
  return { files: synctex.files, pages: synctex.pages, forward, inverse };
}

function chunked(data: Uint8Array, size: number) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < data.length; i += size)
        controller.enqueue(data.slice(i, i + size));
      controller.close();
    },
  });
}

const expected = answers(parseSyncTex(text, { resolveInput }));

describe("reading", () => {
  test("reads gzip and plain files from every kind of source", async () => {
    for (const source of [
      gzip,
      bytes,
      new Blob([gzip]),
      new Blob([bytes]),
      new Response(gzip),
      chunked(gzip, 1000),
    ])
      expect(answers(await readSyncTex(source, { resolveInput }))).toEqual(
        expected,
      );

    expect(answers(parseSyncTex(bytes, { resolveInput }))).toEqual(expected);
  });

  test("joins records split across chunks of any size", async () => {
    for (const size of [1, 2, 7, 4096])
      expect(
        answers(await readSyncTex(chunked(bytes, size), { resolveInput })),
      ).toEqual(expected);
  });

  test("reads Windows line endings", () => {
    const crlf = text.replaceAll("\n", "\r\n");

    expect(answers(parseSyncTex(crlf, { resolveInput }))).toEqual(expected);
  });

  test("keeps every input under its recorded path without a resolver", () => {
    const synctex = parseSyncTex(text);

    expect(synctex.files).toContain(
      "/tmp/synctex-fixture/source/./appendices/one.tex",
    );
    expect(synctex.files.some((path) => path.endsWith("article.cls"))).toBe(
      true,
    );
  });

  test("leaves out inputs the resolver rejects", () => {
    const synctex = parseSyncTex(text, {
      resolveInput: (path) =>
        path.endsWith("/appendices/one.tex") ? "appendix.tex" : undefined,
    });

    expect(synctex.files).toEqual(["appendix.tex"]);
    expect(synctex.forward("main.tex", 5)).toEqual([]);
    // Page 1 has no line from the appendix.
    expect(synctex.inverse(1, 300, 150)).toBeNull();

    const [box] = synctex.forward("appendix.tex", 2);

    expect(
      synctex.inverse(2, box!.x + 10, box!.y + box!.height / 2),
    ).toMatchObject({ path: "appendix.tex", line: 2 });
  });

  test("rejects files that are not SyncTeX, incomplete or transformed", async () => {
    const fail = (content: string) => () => parseSyncTex(content);

    expect(fail("not synctex")).toThrow(SyncTexError);
    expect(fail("SyncTeX Version:2\nContent:\nPostamble:\n")).toThrow(
      "Not a SyncTeX v1 file",
    );
    expect(fail(text.slice(0, text.indexOf("Postamble:")))).toThrow(
      "SyncTeX file is incomplete",
    );
    expect(fail(`${text}Magnification:2000\n`)).toThrow(
      "Unsupported SyncTeX transformation",
    );
    expect(fail(text.replace("Unit:1", "Unit:0"))).toThrow(
      "Unsupported SyncTeX transformation",
    );
    expect(fail(text.replace("Unit:1", "Unit:x"))).toThrow(
      "Invalid SyncTeX preamble",
    );
    expect(fail(text.replace(/^\{1$/m, "{0"))).toThrow("Invalid SyncTeX page");
    expect(
      fail(text.replace(/^h(\d+),(\d+):\d+/m, "h$1,$2:99999999999")),
    ).toThrow("Invalid SyncTeX coordinates");
    expect(fail(`${text}Input:99:${"x".repeat(70_000)}`)).toThrow(
      "SyncTeX record is too long",
    );
    expect(() => parseSyncTex(text, { maxBytes: 1000 })).toThrow(
      "SyncTeX file is too large",
    );
    expect(() => parseSyncTex(text, { maxNodes: 100 })).toThrow(
      "SyncTeX file has too many nodes",
    );
    await expect(
      readSyncTex(new Uint8Array([0x1f, 0x8b, 0])),
    ).rejects.toThrow();
    await expect(readSyncTex(new Uint8Array())).rejects.toThrow(
      "Not a SyncTeX file",
    );
  });

  test("stops reading when aborted", async () => {
    const controller = new AbortController();
    controller.abort(new Error("stop"));

    await expect(
      readSyncTex(gzip, { signal: controller.signal }),
    ).rejects.toThrow("stop");

    const later = new AbortController();
    let pulls = 0;
    const slow = new ReadableStream<Uint8Array>({
      pull(stream) {
        if (++pulls === 3) later.abort(new Error("later"));
        stream.enqueue(bytes.slice((pulls - 1) * 100, pulls * 100));
      },
    });

    await expect(readSyncTex(slow, { signal: later.signal })).rejects.toThrow(
      "later",
    );
  });
});

describe("searching", () => {
  const synctex = parseSyncTex(text, { resolveInput });

  // The fixture's two pages, repeated as twenty.
  const lines = text.split("\n");
  const body = (page: number) => {
    const start = lines.indexOf(`{${page}`);
    return lines.slice(start + 1, lines.indexOf(`}${page}`, start));
  };
  const head = lines.slice(0, lines.indexOf("{1"));
  const inputs = lines.filter((line) => line.startsWith("Input:"));
  const tail = lines.slice(lines.indexOf("Postamble:"));
  const twenty = [
    ...head,
    ...inputs,
    ...Array.from({ length: 20 }, (_, i) => [
      `{${i + 1}`,
      ...body((i % 2) + 1),
      `}${i + 1}`,
    ]).flat(),
    ...tail,
  ].join("\n");

  test("lists files, pages and size", () => {
    expect([...synctex.files].sort()).toEqual([
      "appendices/one.tex",
      "chapters/one.tex",
      "main.tex",
    ]);
    expect(synctex.pages).toEqual([1, 2]);
    expect(synctex.size).toBeGreaterThan(300);
  });

  test("goes from a line to its boxes and back", () => {
    for (const [path, line, page] of [
      ["chapters/one.tex", 2, 1],
      ["appendices/one.tex", 2, 2],
    ] as const) {
      const [box] = synctex.forward(path, line);

      expect(box).toMatchObject({ path, line, page });
      expect(
        synctex.inverse(page, box!.x + 10, box!.y + box!.height / 2),
      ).toMatchObject({ path, line });
    }
  });

  test("takes the closest line with output, trying the next line first", () => {
    // main.tex line 8 is a comment and line 9 is blank: line 9 has no
    // output either, so the search moves on to line 7.
    expect(synctex.forward("main.tex", 8)[0]?.line).toBe(7);
    expect(synctex.forward("main.tex", 3)[0]?.line).toBe(5);
    expect(synctex.forward("main.tex", 1000)[0]?.line).toBeGreaterThan(30);
    expect(synctex.forward("missing.tex", 1)).toEqual([]);
  });

  test("answers the same whatever order pages are searched in", () => {
    const many = parseSyncTex(twenty, { resolveInput });

    expect(many.pages).toHaveLength(20);

    const points = many.pages.flatMap((page) =>
      Array.from({ length: 30 }, (_, i) => ({
        page,
        x: 60 + (i % 6) * 80,
        y: 80 + Math.floor(i / 6) * 120,
      })),
    );
    // Each page's answers from a fresh parse that has searched no other page...
    const freshByPage = new Map(
      many.pages.map((page) => [page, parseSyncTex(twenty, { resolveInput })]),
    );
    const fresh = points.map(({ page, x, y }) =>
      freshByPage.get(page)!.inverse(page, x, y),
    );
    // ...matches the answers of one that searches every page in turn, more
    // pages than it keeps decoded, back and forth.
    const order = [...points.keys()];
    for (const sequence of [order, [...order].reverse()]) {
      const answers: unknown[] = [];
      for (const k of sequence) {
        const { page, x, y } = points[k]!;
        answers[k] = many.inverse(page, x, y);
        many.forward("appendices/one.tex", (k % 5) + 1);
      }

      expect(answers).toEqual(fresh);
    }

    // Forward search finds the appendix on every second page.
    expect(
      many.forward("appendices/one.tex", 2).map(({ page }) => page),
    ).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
  }, 30_000);

  test("indexes lines however they are numbered", () => {
    // A glue in chapters/one.tex with a damaged line number, far beyond the
    // others.
    const far = 2_000_000_000;
    const damaged = parseSyncTex(text.replace(/^g11,\d+:/m, `g11,${far}:`), {
      resolveInput,
    });

    expect(damaged.forward("chapters/one.tex", far)[0]?.line).toBe(far);
    expect(damaged.forward("chapters/one.tex", 1)[0]?.line).toBe(
      synctex.forward("chapters/one.tex", 1)[0]?.line,
    );

    for (const line of [1, 5, 10, 25])
      expect(damaged.forward("main.tex", line)).toEqual(
        synctex.forward("main.tex", line),
      );
  });

  test("returns null off the page or beyond maxDistance", () => {
    expect(synctex.inverse(3, 100, 100)).toBeNull();
    // The top left corner of page 1 is far from any text.
    expect(synctex.inverse(1, 0, 0)).not.toBeNull();
    expect(synctex.inverse(1, 0, 0, { maxDistance: 24 })).toBeNull();

    const [box] = synctex.forward("main.tex", 25);

    expect(
      synctex.inverse(box!.page, box!.x + 1, box!.y + 1, { maxDistance: 0 }),
    ).not.toBeNull();
  });

  // The magnified fixture checks magnification against the synctex tool: it
  // also changes which boxes count as large, so it can't be checked here.
  test("applies the preamble's unit and offsets", () => {
    // XeTeX writes offsets of 1in; start from none.
    const at = (unit: number, x: number, y: number) =>
      parseSyncTex(
        text
          .replace("Unit:1", `Unit:${unit}`)
          .replace(/^X Offset:\d+$/m, `X Offset:${x}`)
          .replace(/^Y Offset:\d+$/m, `Y Offset:${y}`),
        { resolveInput },
      );
    const moved = at(2, 6578176, 3289088);
    const [box] = at(1, 0, 0).forward("appendices/one.tex", 2);
    const [scaled] = moved.forward("appendices/one.tex", 2);

    // An offset of 6578176 scaled points at unit 2 is 200 PDF points.
    expect(scaled!.x).toBeCloseTo(box!.x * 2 + 200, 4);
    expect(scaled!.y).toBeCloseTo(box!.y * 2 + 100, 4);
    expect(scaled!.width).toBeCloseTo(box!.width * 2, 4);
    expect(
      moved.inverse(2, scaled!.x + 40, scaled!.y + scaled!.height / 2),
    ).toMatchObject({ path: "appendices/one.tex", line: 2 });
  });
});
