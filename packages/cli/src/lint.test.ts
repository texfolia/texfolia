import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { run } from "./index.js";

const directories: string[] = [];
afterEach(async () => {
  for (const directory of directories.splice(0))
    await rm(directory, { recursive: true, force: true });
});

async function project(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), "texfolia-lint-"));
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

const sloppy = 'Wait... see figure \\ref{a} and "this".\n';

test("lint reports problems in .tex files with a summary", async () => {
  const root = await project({
    "main.tex": sloppy,
    "chapters/one.tex": "Fine.\n",
    "style.sty": sloppy,
    "node_modules/x/a.tex": sloppy,
  });
  const { code, stdout } = await texfolia(root, ["lint"]);
  expect(code).toBe(0);
  expect(stdout).toBe(
    [
      "main.tex:1:5: warning[ellipsis]: Use \\dots for an ellipsis; three periods are spaced too tightly",
      "main.tex:1:19: warning[nonbreaking-space]: Use ~ before \\ref so a line break can't separate it from the word before",
      "main.tex:1:32: warning[straight-double-quotes]: Use `` and '' for quotation marks; \" prints a closing quote at both ends",
      "Found 3 problems (3 warnings) in 2 files.",
      "2 fixable with --fix, 1 more with --unsafe-fixes.",
      "",
    ].join("\n"),
  );
  expect(await read(root, "main.tex")).toBe(sloppy);
});

test("errors exit with status 1, and warnings do with --error-on-warnings", async () => {
  const root = await project({ "a.tex": "\\begin{itemize}\n" });
  const { code, stdout } = await texfolia(root, ["lint"]);
  expect(code).toBe(1);
  expect(stdout).toContain("Found 1 problem (1 error) in 1 file.");
  const warnings = await project({ "a.tex": "Wait...\n" });
  expect((await texfolia(warnings, ["lint"])).code).toBe(0);
  expect((await texfolia(warnings, ["lint", "--error-on-warnings"])).code).toBe(
    1,
  );
});

test("--fix writes safe fixes, and --unsafe-fixes the rest", async () => {
  const root = await project({ "main.tex": sloppy });
  const fixed = await texfolia(root, ["lint", "--fix"]);
  expect(fixed.code).toBe(0);
  expect(await read(root, "main.tex")).toBe(
    'Wait\\dots{} see figure~\\ref{a} and "this".\n',
  );
  expect(fixed.stdout).toContain("Fixed 2 problems in 1 file.");
  expect(fixed.stdout).toContain("1 with --unsafe-fixes.");
  await texfolia(root, ["lint", "--unsafe-fixes"]);
  expect(await read(root, "main.tex")).toBe(
    "Wait\\dots{} see figure~\\ref{a} and ``this''.\n",
  );
});

test("[lint.rules] from the nearest texfolia.toml, with unknown codes warned about", async () => {
  const root = await project({
    "texfolia.toml":
      '[lint.rules]\nellipsis = "off"\nnonbreaking-space = "error"\nelipsis = "off"\n',
    "main.tex": sloppy,
  });
  const { code, stdout, stderr } = await texfolia(root, ["lint"]);
  expect(code).toBe(1);
  expect(stdout).not.toContain("ellipsis");
  expect(stdout).toContain("error[nonbreaking-space]");
  expect(stderr).toBe(
    "texfolia.toml:4:1: warning[unknown-rule]: lint.rules: No rule is named “elipsis”\n",
  );
});

test("an invalid config stops lint", async () => {
  const root = await project({
    "texfolia.toml": '[lint.rules]\nellipsis = "loud"\n',
    "main.tex": sloppy,
  });
  const { code, stderr } = await texfolia(root, ["lint", "--fix"]);
  expect(code).toBe(2);
  expect(stderr).toContain("texfolia.toml:2:1: error[invalid-value]");
  expect(await read(root, "main.tex")).toBe(sloppy);
});

test("--stdin lints standard input, and with --fix prints the fixed text", async () => {
  const root = await project({});
  const checked = await texfolia(root, ["lint", "--stdin"], "Wait...\n");
  expect(checked.stdout).toContain("<input>:1:5: warning[ellipsis]");
  const fixed = await texfolia(root, ["lint", "--stdin", "--fix"], "Wait...\n");
  expect(fixed.stdout).toBe("Wait\\dots{}\n");
  expect(fixed.stderr).toContain("Fixed 1 problem in 1 file.");
});

test("--format json prints the diagnostics as an array", async () => {
  const root = await project({ "main.tex": "Wait...\n" });
  const { stdout } = await texfolia(root, ["lint", "--format", "json"]);
  expect(JSON.parse(stdout)).toEqual([
    {
      source: "lint",
      code: "ellipsis",
      severity: "warning",
      message:
        "Use \\dots for an ellipsis; three periods are spaced too tightly",
      path: "main.tex",
      line: 1,
      column: 5,
      endLine: 1,
      endColumn: 8,
      fixes: [
        {
          title: "Use \\dots",
          edits: [
            {
              line: 1,
              column: 5,
              endLine: 1,
              endColumn: 8,
              text: "\\dots{}",
            },
          ],
          safe: true,
        },
      ],
    },
  ]);
  expect((await texfolia(root, ["lint", "--format", "xml"])).code).toBe(2);
});
