// What bench/run.ts and bench/compare.ts share: the documents from
// bench/build.sh, and the library built from this checkout or from another
// Git revision.
import { mkdir, rm } from "node:fs/promises";

const here = new URL(".", import.meta.url).pathname;
export const cache = `${here}.cache`;

const sizes = ["small", "large", "huge"];
const engines = ["pdflatex", "xelatex", "lualatex"];

/**
 * The benchmark documents, as paths in `cache` such as `huge/xelatex.synctex.gz`,
 * smallest first, keeping those whose path contains `filter`.
 */
export function documents(filter?: string) {
  const engine = (file: string) =>
    file.split("/")[1]!.replace(".synctex.gz", "");
  const files = [...new Bun.Glob("*/*.synctex.gz").scanSync(cache)]
    .filter((file) => !filter || file.includes(filter))
    .sort(
      (a, b) =>
        sizes.indexOf(a.split("/")[0]!) - sizes.indexOf(b.split("/")[0]!) ||
        engines.indexOf(engine(a)) - engines.indexOf(engine(b)),
    );
  if (!files.length) {
    console.error("No documents. Run `bun run bench:build` first.");
    process.exit(1);
  }
  return files;
}

/**
 * The library bundled into one ES module that Bun and Node can import: from
 * this checkout, or from the `src` folder of a Git revision.
 */
export async function build(ref?: string) {
  await mkdir(`${cache}/lib`, { recursive: true });
  let entry = `${here}../src/index.ts`;
  if (ref) {
    const source = `${cache}/lib/baseline`;
    await rm(source, { recursive: true, force: true });
    await mkdir(source, { recursive: true });
    const archive = Bun.spawnSync(["git", "archive", ref, "--", "src"], {
      cwd: `${here}..`,
    });
    if (archive.exitCode) throw new Error(archive.stderr.toString());
    Bun.spawnSync(["tar", "-x", "-C", source], { stdin: archive.stdout });
    entry = `${source}/src/index.ts`;
  }
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "esm",
  });
  if (!result.success) throw new AggregateError(result.logs, "Build failed");
  const out = `${cache}/lib/${ref ? "baseline" : "current"}.js`;
  await Bun.write(out, await result.outputs[0]!.text());
  return out;
}

// bench/build.sh compiles in /tmp/bench/source.
const prefix = "/tmp/bench/source/./";
export const resolveInput = (input: string) =>
  input.startsWith(prefix) ? input.slice(prefix.length) : undefined;
