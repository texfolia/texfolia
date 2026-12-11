import { describe, expect, test } from "bun:test";
import { join } from "node:path";

import { parseConfig } from "@texfolia/lint";
import * as v from "valibot";

import { sourcePathSchema } from "#/lib/projects/path-policy";

import {
  readStarters,
  renderCatalog,
  renderStartersJson,
  startersDir,
} from "../../../scripts/templates/starters";
import { starterCatalog } from "./catalog";
import { findStarter, starters } from "./index";

const src = import.meta.dir;

describe("generated files", () => {
  test("match starters/ (run `bun run --cwd apps/web templates:generate` after editing a starter)", async () => {
    const fresh = await readStarters();

    expect(await Bun.file(join(src, "starters.json")).text()).toBe(
      renderStartersJson(fresh),
    );
    expect(await Bun.file(join(src, "catalog.ts")).text()).toBe(
      renderCatalog(fresh),
    );
  });
});

describe("starters", () => {
  test("ships the starters Nate chose for v1, in order", () => {
    expect(starters.map((starter) => starter.id)).toEqual([
      "article",
      "two-column",
      "thesis",
      "slides",
    ]);
  });

  test("lists the same starters in the catalog, without files", () => {
    expect(
      starterCatalog.map(({ id, title, description }) => ({
        id,
        title,
        description,
      })),
    ).toEqual(
      starters.map(({ id, title, description }) => ({
        id,
        title,
        description,
      })),
    );

    for (const entry of starterCatalog) expect("files" in entry).toBe(false);
  });

  test("lists each starter's file paths and compile settings", () => {
    for (const entry of starterCatalog) {
      const starter = findStarter(entry.id)!;

      expect(entry.paths).toEqual(starter.files.map((file) => file.path));
      expect(entry.paths).toContain(entry.main);
      expect(entry.engine).toMatch(/^(pdflatex|xelatex|lualatex)$/);
    }
  });

  test("finds a starter by id", () => {
    expect(findStarter("thesis")?.title).toBe("Thesis");
    expect(findStarter("missing")).toBeUndefined();
  });

  for (const starter of starters) {
    describe(starter.id, () => {
      test("has valid project paths", () => {
        const seen = new Set<string>();
        for (const file of starter.files) {
          expect(v.safeParse(sourcePathSchema, file.path).success).toBe(true);
          expect(seen.has(file.path.toLowerCase())).toBe(false);

          seen.add(file.path.toLowerCase());
        }
      });

      test("has a valid texfolia.toml naming a main file it ships", () => {
        const config = starter.files.find(
          (file) => file.path === "texfolia.toml",
        );

        expect(config).toBeDefined();

        const parsed = parseConfig(config!.content, "texfolia.toml");

        expect(parsed.diagnostics).toEqual([]);

        const main = parsed.config?.compile?.main;

        expect(main).toBeDefined();
        expect(
          starter.files.some(
            (file) => file.path === main && file.kind === "text",
          ),
        ).toBe(true);
      });

      test("has a preview image", async () => {
        const preview = Bun.file(join(startersDir, starter.id, "preview.png"));

        expect(await preview.exists()).toBe(true);

        const header = new Uint8Array(await preview.slice(0, 8).arrayBuffer());

        expect([...header]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
      });
    });
  }
});
