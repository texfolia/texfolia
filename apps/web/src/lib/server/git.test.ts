import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import git from "isomorphic-git";

describe("Native filesystem and isomorphic-git", () => {
  test("commits nested text and binary files, branches, switches, and serializes cleanly", async () => {
    const dir = await mkdtemp(join(tmpdir(), "texfolia-git-test-"));
    const restored = await mkdtemp(join(tmpdir(), "texfolia-git-restore-"));
    try {
      await mkdir(join(dir, "figures"));
      await git.init({ fs, dir, defaultBranch: "main" });

      const binaryPng = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ]);
      await writeFile(
        join(dir, "main.tex"),
        "\\documentclass{article}\n\\begin{document}Main\\end{document}\n",
      );
      await writeFile(join(dir, "figures", "plot.png"), binaryPng);

      await git.add({ fs, dir, filepath: "main.tex" });
      await git.add({ fs, dir, filepath: "figures/plot.png" });
      const sha1 = await git.commit({
        fs,
        dir,
        message: "Initial commit",
        author: { name: "Test", email: "test@example.com" },
      });
      expect(sha1.length).toBe(40);

      // Branch and modify
      await git.branch({ fs, dir, ref: "review-edits", checkout: true });
      await writeFile(
        join(dir, "main.tex"),
        "\\documentclass{article}\n\\begin{document}Review branch\\end{document}\n",
      );
      await git.add({ fs, dir, filepath: "main.tex" });
      const sha2 = await git.commit({
        fs,
        dir,
        message: "Reviewer edits",
        author: { name: "Test", email: "test@example.com" },
      });
      expect(sha2).not.toBe(sha1);

      await cp(join(dir, ".git"), join(restored, ".git"), { recursive: true });
      expect(await git.currentBranch({ fs, dir: restored })).toBe(
        "review-edits",
      );
      await git.checkout({ fs, dir: restored, ref: "main", force: true });
      expect(await readFile(join(restored, "main.tex"), "utf8")).toContain(
        "Main",
      );
      expect(
        new Uint8Array(await readFile(join(restored, "figures", "plot.png"))),
      ).toEqual(binaryPng);
    } finally {
      await rm(dir, { recursive: true, force: true });
      await rm(restored, { recursive: true, force: true });
    }
  });
});
