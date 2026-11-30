// Reads the answers of the official `synctex` command line tool, recorded by
// scripts/generate-fixtures.sh.
import { readSyncTex } from "../src/index.ts";

export const engines = ["pdflatex", "xelatex", "lualatex"] as const;
export const fixtures = ["project", "magnified", "forms"] as const;

// The fixtures compile in /tmp/texfolia-fixture/source.
const prefix = "/tmp/texfolia-fixture/source/./";
export const resolveInput = (path: string) =>
  path.startsWith(prefix) && path.endsWith(".tex")
    ? path.slice(prefix.length)
    : undefined;

/** A box from `synctex view`: v is the bottom edge and H the full height. */
export type ViewBox = {
  page: number;
  h: number;
  v: number;
  W: number;
  H: number;
};
/** The first answer of `synctex edit` at a point. */
export type EditPoint = {
  page: number;
  x: number;
  y: number;
  path: string;
  line: number;
};

export async function loadFixture(name: string, engine: string) {
  const base = new URL(`fixtures/${name}/generated/${engine}`, import.meta.url)
    .pathname;
  const file = (suffix: string) => Bun.file(`${base}${suffix}`);
  const synctex = await readSyncTex(file(".synctex.gz"), { resolveInput });
  const view = new Map<string, ViewBox[]>();
  for (const [path, line, page, h, v, W, H] of rows(
    await file(".view.tsv").text(),
  )) {
    const key = `${path}:${line}`;
    const boxes = view.get(key) ?? [];
    boxes.push({
      page: Number(page),
      h: Number(h),
      v: Number(v),
      W: Number(W),
      H: Number(H),
    });
    view.set(key, boxes);
  }
  // When the nodes left and right of a point are on different lines, the tool
  // prints both, best first.
  const edit = new Map<string, EditPoint>();
  for (const [page, x, y, path, line] of rows(await file(".edit.tsv").text())) {
    const key = `${page} ${x} ${y}`;
    if (edit.has(key)) continue;
    edit.set(key, {
      page: Number(page),
      x: Number(x),
      y: Number(y),
      path: path!,
      line: Number(line),
    });
  }
  return { synctex, view, edit: [...edit.values()] };
}

function rows(text: string) {
  return text
    .split("\n")
    .filter(Boolean)
    .map((row) => row.split("\t"));
}
