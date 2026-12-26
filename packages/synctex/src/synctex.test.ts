import { describe, expect, test } from "bun:test";

import { engines, fixtures, loadFixture } from "../test/cli.ts";

// Every fixture, compiled with every engine, against the answers of the
// official `synctex` tool: forward search for every source line, and inverse
// search at a grid of points and at the middle of every box.
describe.each(fixtures)("%s", (fixture) => {
  test.each(engines)("%s gives the same answers as synctex", async (engine) => {
    const { synctex, view, edit } = await loadFixture(fixture, engine);

    expect(view.size).toBeGreaterThan(0);

    for (const [key, expected] of view) {
      const [path, line] = key.split(":");
      const actual = synctex
        .forward(path!, Number(line))
        .map(({ page, x, y, width, height }) =>
          [page, x, y + height, width, height].map(round).join(" "),
        );
      // pdfTeX forms are left out; the tool reports their contents at 0,0.
      const boxes = expected
        .filter(({ h, v, W }) => h || v || W)
        .map(({ page, h, v, W, H }) => [page, h, v, W, H].map(round).join(" "));

      expect(new Set(actual), key).toEqual(new Set(boxes));
    }

    expect(edit.length).toBeGreaterThan(300);

    for (const { page, x, y, path, line } of edit) {
      // A form reference has no line of its own.
      if (line === 0) continue;
      const found = synctex.inverse(page, x, y);

      expect(found && `${found.path}:${found.line}`, `${page} ${x},${y}`).toBe(
        `${path}:${line}`,
      );
    }
  });
});

// The tool prints six decimals; scaled points convert with rounding error.
const round = (value: number) => Math.round(value * 100) / 100;
