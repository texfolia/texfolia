#!/usr/bin/env bun
// Packages the Texfolia VS Code extension.
//
// Without flags it builds one universal VSIX with no bundled server (the
// extension then falls back to `texfolia.path`, node_modules, and PATH).
//
//   bun scripts/package.ts
//   bun scripts/package.ts --target linux-x64 --binary ../../target/release/texfolia
//   bun scripts/package.ts --artifacts <dir>   # every platform + universal
//
// Add `--pre-release` to mark the VSIXes as pre-release builds.
//
// `--artifacts` expects the layout cli-release.yml produces:
// `<dir>/<rust-triple>/texfolia[.exe]`.

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

import { $ } from "bun";

/**
 * VS Code platform target → Rust target triple. Linux uses the static musl
 * builds so one binary also runs on older glibc distributions and Alpine.
 */
export const TARGETS = {
  "linux-x64": "x86_64-unknown-linux-musl",
  "linux-arm64": "aarch64-unknown-linux-musl",
  "alpine-x64": "x86_64-unknown-linux-musl",
  "alpine-arm64": "aarch64-unknown-linux-musl",
  "darwin-x64": "x86_64-apple-darwin",
  "darwin-arm64": "aarch64-apple-darwin",
  "win32-x64": "x86_64-pc-windows-msvc",
  "win32-arm64": "aarch64-pc-windows-msvc",
} as const;

export type VscodeTarget = keyof typeof TARGETS;

const root = resolve(import.meta.dir, "..");
const binDir = join(root, "bin");
const distDir = join(root, "dist");
const vsce = join(root, "node_modules", ".bin", "vsce");
const { version } = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
) as { version: string };

function isTarget(value: string): value is VscodeTarget {
  return Object.hasOwn(TARGETS, value);
}

/** Extra `vsce package` flags, such as `--pre-release`. */
const flags: string[] = [];

async function packageOne(
  target?: VscodeTarget,
  binary?: string,
): Promise<string> {
  rmSync(binDir, { recursive: true, force: true });
  const name = target ? `texfolia-vscode-${target}` : "texfolia-vscode";
  const out = join(distDir, `${name}-${version}.vsix`);

  try {
    if (target) {
      if (!binary || !existsSync(binary)) {
        throw new Error(`Missing server binary for ${target}: ${binary}`);
      }
      const file = target.startsWith("win32") ? "texfolia.exe" : "texfolia";
      mkdirSync(binDir, { recursive: true });
      copyFileSync(binary, join(binDir, file));
      chmodSync(join(binDir, file), 0o755);
      await $`${process.execPath} ${vsce} package --no-dependencies ${flags} --target ${target} --out ${out}`.cwd(
        root,
      );
    } else {
      await $`${process.execPath} ${vsce} package --no-dependencies ${flags} --out ${out}`.cwd(
        root,
      );
    }
  } finally {
    rmSync(binDir, { recursive: true, force: true });
  }

  console.log(`Packaged ${out}`);
  return out;
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      target: { type: "string" },
      binary: { type: "string" },
      artifacts: { type: "string" },
      "pre-release": { type: "boolean" },
    },
  });

  if (values["pre-release"]) flags.push("--pre-release");
  mkdirSync(distDir, { recursive: true });
  await $`bun run build`.cwd(root);

  if (values.artifacts) {
    const artifacts = resolve(values.artifacts);
    for (const [target, triple] of Object.entries(TARGETS)) {
      const file = target.startsWith("win32") ? "texfolia.exe" : "texfolia";
      await packageOne(target as VscodeTarget, join(artifacts, triple, file));
    }
    await packageOne();
  } else if (values.target) {
    if (!isTarget(values.target)) {
      throw new Error(
        `Unknown target ${values.target}; expected one of ${Object.keys(TARGETS).join(", ")}`,
      );
    }
    await packageOne(values.target, values.binary && resolve(values.binary));
  } else {
    await packageOne();
  }
}
