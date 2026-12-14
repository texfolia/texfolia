import { describe, expect, test } from "bun:test";

import * as v from "valibot";

import { buildSnapshotSchema } from "~/features/builds/build-schema";

import {
  loadSyncTex,
  pdfToSource,
  projectInput,
  rotatePdfPoint,
  sourceToPdf,
  syncTexArtifact,
} from "./synctex";

const fixture = await Bun.file(
  new URL("../../../../test/fixtures/synctex/main.synctex", import.meta.url),
).text();
const paths = ["main.tex", "chapters/one.tex", "appendices/one.tex"];
const load = (text: string, projectPaths = paths) =>
  loadSyncTex(new Blob([text]), projectPaths);

describe("SyncTeX navigation", () => {
  test("maps real XeTeX output across two pages and same-named project files", async () => {
    const index = await load(fixture);
    for (const [path, page] of [
      ["chapters/one.tex", 1],
      ["appendices/one.tex", 2],
    ] satisfies [string, number][]) {
      const location = sourceToPdf(index, path, 2);

      expect(location?.page).toBe(page);

      if (!location) throw new Error("Missing fixture source");

      expect(
        pdfToSource(
          index,
          page,
          location.x + location.width / 2,
          location.y + location.height / 2,
        ),
      ).toMatchObject({ path, line: 2 });
    }
    // `synctex view -i 2:1:<source>/appendices/one.tex -o main.pdf`
    // reports h=133.768372, v=191.609436, H=9.075951 (top = v-H).
    const appendix = sourceToPdf(index, "appendices/one.tex", 2);

    expect(appendix?.x).toBeCloseTo(133.768372, 4);
    expect(appendix?.y).toBeCloseTo(182.533485, 4);
    expect(appendix?.height).toBeCloseTo(9.075951, 4);
    // Clicks far from any text don't navigate.
    expect(pdfToSource(index, 2, 0, 0)).toBeNull();
    expect(sourceToPdf(index, "missing.tex", 1)).toBeNull();
    expect(sourceToPdf(index, "chapters/one.tex", 99)?.path).toBe(
      "chapters/one.tex",
    );
  });

  test("reads plain and gzip artifacts, rejects corrupt and incomplete maps", async () => {
    const plain = await loadSyncTex(new Blob([fixture]), paths);
    const gzip = await loadSyncTex(new Blob([Bun.gzipSync(fixture)]), paths);

    expect(gzip.files).toEqual(plain.files);
    expect(sourceToPdf(gzip, "main.tex", 3)).toEqual(
      sourceToPdf(plain, "main.tex", 3),
    );
    await expect(
      loadSyncTex(new Blob([new Uint8Array([31, 139, 0])]), paths),
    ).rejects.toThrow();
    await expect(load("not synctex")).rejects.toThrow();
    await expect(load(fixture.split("Postamble:")[0] ?? "")).rejects.toThrow();
    await expect(load(`${fixture}Magnification:2\n`)).rejects.toThrow();
  });

  test("resolves only exact project paths and excludes system inputs", async () => {
    await expect(load(fixture, ["one.tex"])).rejects.toThrow(
      "no usable source locations",
    );

    const relative = fixture.replaceAll(
      "/private/tmp/texfolia-synctex-fixture/source/./",
      "./",
    );

    expect(
      sourceToPdf(await load(relative), "appendices/one.tex", 2)?.page,
    ).toBe(2);
    await expect(
      load(
        relative.replaceAll("./appendices/one.tex", "../../appendices/one.tex"),
        ["appendices/one.tex"],
      ),
    ).rejects.toThrow();
    expect([...(await load(fixture)).files].sort()).toEqual([...paths].sort());

    const resolve = projectInput(paths);

    expect(resolve("/tmp/texfolia-abc/source/./chapters/one.tex")).toBe(
      "chapters/one.tex",
    );
    expect(resolve("chapters/../main.tex")).toBe("main.tex");
    expect(resolve("../main.tex")).toBeUndefined();
    expect(resolve("/usr/share/texlive/article.cls")).toBeUndefined();
    expect(resolve("/tmp/texfolia-abc/source/other.tex")).toBeUndefined();
  });

  test("requires the displayed PDF generation and matching sidecar stem", () => {
    const build = v.parse(buildSnapshotSchema, {
      revision: 2,
      artifacts: {
        id: "saved-build",
        revision: 1,
        digest: "digest",
        builtAt: "now",
        builtBy: "user",
        engine: "tectonic",
        pdf: "main.pdf",
        files: [
          { path: "other.synctex.gz", key: "other", sizeBytes: 1 },
          { path: "main.synctex.gz", key: "saved-map", sizeBytes: 1 },
        ],
      },
    });

    expect(
      syncTexArtifact({ build, pdfBuildId: "streaming-build" }),
    ).toBeNull();
    expect(syncTexArtifact({ build, pdfBuildId: "saved-build" })?.key).toBe(
      "saved-map",
    );

    build.artifacts?.files.pop();

    expect(syncTexArtifact({ build, pdfBuildId: "saved-build" })).toBeNull();
  });

  test("transforms click coordinates through every rotation", () => {
    for (const rotation of [0, 90, 180, 270]) {
      const rendered = rotatePdfPoint(0.2, 0.7, rotation);
      const source = rotatePdfPoint(rendered.x, rendered.y, -rotation);

      expect(source.x).toBeCloseTo(0.2);
      expect(source.y).toBeCloseTo(0.7);
    }
  });
});
