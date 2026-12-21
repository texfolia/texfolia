import { describe, expect, test } from "bun:test";

import git from "isomorphic-git";

import { MemoryFs } from "./git/memory-fs.ts";

describe("MemoryFs & isomorphic-git real repository operations", () => {
  test("commits nested text and binary files, branches, switches, and serializes cleanly", async () => {
    const fs = new MemoryFs();
    await fs.promises.mkdir("/repo");
    await git.init({ fs, dir: "/repo", defaultBranch: "main" });

    const binaryPng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    await fs.promises.writeFile(
      "/repo/main.tex",
      "\\documentclass{article}\n\\begin{document}Main\\end{document}\n",
    );
    await fs.promises.writeFile("/repo/figures/plot.png", binaryPng);

    await git.add({ fs, dir: "/repo", filepath: "main.tex" });
    await git.add({ fs, dir: "/repo", filepath: "figures/plot.png" });
    const sha1 = await git.commit({
      fs,
      dir: "/repo",
      message: "Initial commit",
      author: { name: "Test", email: "test@example.com" },
    });
    expect(sha1.length).toBe(40);

    // Branch and modify
    await git.branch({ fs, dir: "/repo", ref: "review-edits", checkout: true });
    await fs.promises.writeFile(
      "/repo/main.tex",
      "\\documentclass{article}\n\\begin{document}Review branch\\end{document}\n",
    );
    await git.add({ fs, dir: "/repo", filepath: "main.tex" });
    const sha2 = await git.commit({
      fs,
      dir: "/repo",
      message: "Reviewer edits",
      author: { name: "Test", email: "test@example.com" },
    });
    expect(sha2).not.toBe(sha1);

    // Round-trip serialize/deserialize (R2 persistence)
    const restored = MemoryFs.deserialize(fs.serialize());
    expect(await git.currentBranch({ fs: restored, dir: "/repo" })).toBe(
      "review-edits",
    );

    // Switch back to main and confirm original file + binary preserved
    await git.checkout({
      fs: restored,
      dir: "/repo",
      ref: "main",
      force: true,
    });
    const files = restored.listWorktreeFiles("/repo");
    expect(new TextDecoder().decode(files.get("main.tex"))).toContain("Main");
    expect(Array.from(files.get("figures/plot.png") ?? [])).toEqual(
      Array.from(binaryPng),
    );
  });
});
