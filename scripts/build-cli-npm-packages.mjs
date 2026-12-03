#!/usr/bin/env node
// Generates the 8 @texfolia/cli-* platform npm packages from built Rust binaries.
//
// Usage:
//   node scripts/build-cli-npm-packages.mjs --artifacts <dir> --out <dir> [--version <ver>]
//
// Expects `<artifacts>/<rust-target>/texfolia[.exe]` for each target present.

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const cliManifest = JSON.parse(
  readFileSync(join(root, "packages/cli/package.json"), "utf8"),
);

export const TARGETS = [
  {
    triple: "x86_64-unknown-linux-gnu",
    pkg: "@texfolia/cli-linux-x64-gnu",
    os: ["linux"],
    cpu: ["x64"],
    libc: ["glibc"],
    bin: "texfolia",
  },
  {
    triple: "aarch64-unknown-linux-gnu",
    pkg: "@texfolia/cli-linux-arm64-gnu",
    os: ["linux"],
    cpu: ["arm64"],
    libc: ["glibc"],
    bin: "texfolia",
  },
  {
    triple: "x86_64-unknown-linux-musl",
    pkg: "@texfolia/cli-linux-x64-musl",
    os: ["linux"],
    cpu: ["x64"],
    libc: ["musl"],
    bin: "texfolia",
  },
  {
    triple: "aarch64-unknown-linux-musl",
    pkg: "@texfolia/cli-linux-arm64-musl",
    os: ["linux"],
    cpu: ["arm64"],
    libc: ["musl"],
    bin: "texfolia",
  },
  {
    triple: "x86_64-apple-darwin",
    pkg: "@texfolia/cli-darwin-x64",
    os: ["darwin"],
    cpu: ["x64"],
    bin: "texfolia",
  },
  {
    triple: "aarch64-apple-darwin",
    pkg: "@texfolia/cli-darwin-arm64",
    os: ["darwin"],
    cpu: ["arm64"],
    bin: "texfolia",
  },
  {
    triple: "x86_64-pc-windows-msvc",
    pkg: "@texfolia/cli-win32-x64-msvc",
    os: ["win32"],
    cpu: ["x64"],
    bin: "texfolia.exe",
  },
  {
    triple: "aarch64-pc-windows-msvc",
    pkg: "@texfolia/cli-win32-arm64-msvc",
    os: ["win32"],
    cpu: ["arm64"],
    bin: "texfolia.exe",
  },
];

const { values } = parseArgs({
  options: {
    artifacts: { type: "string" },
    out: { type: "string" },
    version: { type: "string" },
  },
});

if (!values.artifacts || !values.out) {
  console.error(
    "Usage: node scripts/build-cli-npm-packages.mjs --artifacts <dir> --out <dir> [--version <ver>]",
  );
  process.exit(1);
}

const version = values.version ?? cliManifest.version;
const licensePath = join(root, "packages/cli/LICENSE");
let built = 0;

for (const target of TARGETS) {
  const srcBin = join(values.artifacts, target.triple, target.bin);
  if (!existsSync(srcBin)) {
    console.warn(`Skipping ${target.pkg}: missing ${srcBin}`);
    continue;
  }

  const pkgDir = join(values.out, target.triple);
  mkdirSync(pkgDir, { recursive: true });

  const destBin = join(pkgDir, target.bin);
  copyFileSync(srcBin, destBin);
  if (!target.bin.endsWith(".exe")) {
    chmodSync(destBin, 0o755);
  }
  copyFileSync(licensePath, join(pkgDir, "LICENSE"));

  const manifest = {
    name: target.pkg,
    version,
    description: `Prebuilt native texfolia binary for ${target.triple}.`,
    license: "MIT",
    repository: {
      type: "git",
      url: "git+https://github.com/texfolia/texfolia.git",
      directory: "crates/texfolia_cli",
    },
    homepage: cliManifest.homepage,
    bugs: cliManifest.bugs,
    os: target.os,
    cpu: target.cpu,
    ...(target.libc ? { libc: target.libc } : {}),
    files: [target.bin, "LICENSE", "README.md"],
    publishConfig: {
      access: "public",
    },
  };

  writeFileSync(
    join(pkgDir, "package.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  writeFileSync(
    join(pkgDir, "README.md"),
    `# ${target.pkg}\n\nPrebuilt native \`texfolia\` binary for \`${target.triple}\`. Install the top-level \`texfolia\` package instead of installing this package directly.\n`,
  );
  console.log(`Generated ${target.pkg}@${version} -> ${pkgDir}`);
  built++;
}

if (built === 0) {
  console.error("No platform binaries were found.");
  process.exit(1);
}
