import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import manifest from "../package.json" with { type: "json" };
import { fmtDiagnostics, run } from "./index.js";

const messy = "\\begin{itemize}\n\\item Hello\n\\end{itemize}\n";
const twoSpaces = "\\begin{itemize}\n  \\item Hello\n\\end{itemize}\n";
const fourSpaces = "\\begin{itemize}\n    \\item Hello\n\\end{itemize}\n";

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

async function project(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), "texfolia-cli-"));
  directories.push(root);
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
}

async function texfolia(cwd: string, args: string[], stdin = "") {
  let stdout = "";
  let stderr = "";
  const code = await run(args, {
    cwd,
    stdout: (text) => void (stdout += text),
    stderr: (text) => void (stderr += text),
    stdin: async () => stdin,
  });
  return { code, stdout, stderr };
}

const read = (root: string, path: string) => readFile(join(root, path), "utf8");

test("fmt formats LaTeX files under a directory and leaves others", async () => {
  const root = await project({
    "main.tex": messy,
    "chapters/one.tex": messy,
    "refs.bib": "@article{a,\ntitle={A}}\n",
    "notes.txt": messy,
    ".hidden/skip.tex": messy,
    "node_modules/pkg/skip.tex": messy,
  });
  const { code, stdout } = await texfolia(root, ["fmt"]);
  expect(code).toBe(0);
  expect(await read(root, "main.tex")).toBe(twoSpaces);
  expect(await read(root, "chapters/one.tex")).toBe(twoSpaces);
  expect(await read(root, "notes.txt")).toBe(messy);
  expect(await read(root, ".hidden/skip.tex")).toBe(messy);
  expect(await read(root, "node_modules/pkg/skip.tex")).toBe(messy);
  expect(stdout).toMatch(/^2 files reformatted, 1 file left unchanged\n$/);
});

test("fmt reads [fmt] from the nearest texfolia.toml", async () => {
  const root = await project({
    "texfolia.toml": "[fmt]\ntabsize = 4\n",
    "main.tex": messy,
    "appendix/texfolia.toml": "[fmt]\ntabchar = 'tab'\ntabsize = 1\n",
    "appendix/a.tex": messy,
    "appendix/deep/b.tex": messy,
  });
  expect((await texfolia(join(root, "appendix"), ["fmt", ".."])).code).toBe(0);
  expect(await read(root, "main.tex")).toBe(fourSpaces);
  const tab = "\\begin{itemize}\n\t\\item Hello\n\\end{itemize}\n";
  expect(await read(root, "appendix/a.tex")).toBe(tab);
  expect(await read(root, "appendix/deep/b.tex")).toBe(tab);
});

test("--config replaces the nearest config", async () => {
  const root = await project({
    "texfolia.toml": "[fmt]\ntabsize = 4\n",
    "other.toml": "[fmt]\ntabsize = 3\n",
    "main.tex": messy,
  });
  await texfolia(root, ["fmt", "--config", "other.toml", "main.tex"]);
  expect(await read(root, "main.tex")).toContain("\n   \\item");
});

test("--check lists files that would change and writes nothing", async () => {
  const root = await project({ "a.tex": messy, "b.tex": twoSpaces });
  const { code, stdout } = await texfolia(root, ["fmt", "--check"]);
  expect(code).toBe(1);
  expect(stdout).toBe(
    "Would reformat: a.tex\n1 file would be reformatted, 1 file already formatted\n",
  );
  expect(await read(root, "a.tex")).toBe(messy);
  expect((await texfolia(root, ["fmt", "--check", "b.tex"])).code).toBe(0);
});

test("an invalid config stops fmt before it writes anything", async () => {
  const root = await project({
    "texfolia.toml": "[fmt]\ntabsize = 300\ncolour = 'red'\n",
    "main.tex": messy,
  });
  const { code, stderr } = await texfolia(root, ["fmt"]);
  expect(code).toBe(2);
  expect(stderr).toContain("texfolia.toml:2:1: error[invalid-value]");
  expect(stderr).toContain("texfolia.toml:3:1: error[unknown-key]");
  expect(await read(root, "main.tex")).toBe(messy);

  const missing = await texfolia(root, ["fmt", "--config", "nope.toml"]);
  expect(missing.code).toBe(2);
  expect(missing.stderr).toContain("nope.toml:1: error[not-found]");
});

test("--stdin formats standard input with the config in cwd", async () => {
  const root = await project({ "texfolia.toml": "[fmt]\ntabsize = 4\n" });
  const { code, stdout } = await texfolia(root, ["fmt", "--stdin"], messy);
  expect(code).toBe(0);
  expect(stdout).toBe(fourSpaces);
  expect(
    (await texfolia(root, ["fmt", "--stdin", "--check"], messy)).code,
  ).toBe(1);
  expect((await texfolia(root, ["fmt", "--stdin", "a.tex"])).code).toBe(2);
});

test("fmt shows tex-fmt's warnings as diagnostics unless quiet", async () => {
  const root = await project({ "main.tex": "a \\end{x}\n" });
  const { code, stderr } = await texfolia(root, ["fmt"]);
  expect(code).toBe(0);
  expect(stderr).toContain(
    "main.tex:2: warning[tex-fmt]: Line 2 (1). Indent is negative.",
  );
  await writeFile(join(root, "main.tex"), "a \\end{x}\n");
  expect((await texfolia(root, ["fmt", "-q"])).stderr).toBe("");
});

test("fmtDiagnostics finds the line in each message", () => {
  expect(
    fmtDiagnostics(
      "Indent does not return to zero. Last non-indented line is line 7 \nOther\n",
      "a.tex",
    ),
  ).toEqual([
    {
      source: "fmt",
      code: "tex-fmt",
      severity: "warning",
      message:
        "Indent does not return to zero. Last non-indented line is line 7",
      path: "a.tex",
      line: 7,
    },
    {
      source: "fmt",
      code: "tex-fmt",
      severity: "warning",
      message: "Other",
      path: "a.tex",
      line: 1,
    },
  ]);
});

test("missing paths, unknown commands and bad options fail with status 2", async () => {
  const root = await project({ "a.tex": messy });
  const missing = await texfolia(root, ["fmt", "nope.tex", "a.tex"]);
  expect(missing.code).toBe(2);
  expect(missing.stderr).toContain("nope.tex: No such file or directory");
  expect(await read(root, "a.tex")).toBe(twoSpaces);
  expect((await texfolia(root, ["nope"])).code).toBe(2);
  expect((await texfolia(root, ["fmt", "--wat"])).code).toBe(2);
  expect((await texfolia(root, [])).code).toBe(2);
  expect((await texfolia(root, ["--help"])).code).toBe(0);
  expect((await texfolia(root, ["fmt", "--help"])).stdout).toContain(
    "texfolia fmt",
  );
  expect((await texfolia(root, ["--version"])).stdout).toBe(
    `${manifest.version}\n`,
  );
});
