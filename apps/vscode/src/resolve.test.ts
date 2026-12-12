import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

import {
  buildServerArgs,
  bundledBinaryPath,
  resolveTexfoliaBinary,
} from "./resolve";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "texfolia-vscode-"));
  tempDirs.push(dir);
  return dir;
}

function makeExecutable(path: string): void {
  writeFileSync(path, "#!/bin/sh\nexit 0\n");
  chmodSync(path, 0o755);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("resolveTexfoliaBinary", () => {
  test("prefers explicit texfolia.path setting over workspace and PATH", () => {
    const root = makeTempDir();
    const explicit = join(root, "custom-texfolia");
    const wsBin = join(root, "node_modules", ".bin");
    const pathBin = join(root, "path-bin");
    mkdirSync(wsBin, { recursive: true });
    mkdirSync(pathBin, { recursive: true });

    makeExecutable(explicit);
    makeExecutable(join(wsBin, "texfolia"));
    makeExecutable(join(pathBin, "texfolia"));

    const result = resolveTexfoliaBinary({
      configuredPath: explicit,
      workspaceFolders: [root],
      envPath: pathBin,
      platform: "linux",
    });

    expect(result).toEqual({ command: explicit, source: "setting" });
  });

  test("resolves relative texfolia.path against workspace folder", () => {
    const root = makeTempDir();
    const relDir = join(root, "target", "release");
    mkdirSync(relDir, { recursive: true });
    const bin = join(relDir, "texfolia");
    makeExecutable(bin);

    const result = resolveTexfoliaBinary({
      configuredPath: "./target/release/texfolia",
      workspaceFolders: [root],
      envPath: "",
      platform: "linux",
    });

    expect(result).toEqual({ command: bin, source: "setting" });
  });

  test("prefers the bundled binary over workspace and PATH", () => {
    const root = makeTempDir();
    const extension = join(root, "extension");
    const wsBin = join(root, "node_modules", ".bin");
    mkdirSync(join(extension, "bin"), { recursive: true });
    mkdirSync(wsBin, { recursive: true });
    const bundled = bundledBinaryPath(extension, "linux");
    makeExecutable(bundled);
    makeExecutable(join(wsBin, "texfolia"));

    const result = resolveTexfoliaBinary({
      bundledPath: bundled,
      workspaceFolders: [root],
      envPath: "",
      platform: "linux",
    });

    expect(bundled).toBe(join(extension, "bin", "texfolia"));
    expect(result).toEqual({ command: bundled, source: "bundled" });
  });

  test("texfolia.path overrides the bundled binary", () => {
    const root = makeTempDir();
    const explicit = join(root, "custom-texfolia");
    const bundled = join(root, "bundled-texfolia");
    makeExecutable(explicit);
    makeExecutable(bundled);

    const result = resolveTexfoliaBinary({
      configuredPath: explicit,
      bundledPath: bundled,
      envPath: "",
      platform: "linux",
    });

    expect(result).toEqual({ command: explicit, source: "setting" });
  });

  test("skips a missing bundled binary (universal VSIX)", () => {
    const root = makeTempDir();
    const pathBin = join(root, "path-bin");
    mkdirSync(pathBin, { recursive: true });
    const pathExec = join(pathBin, "texfolia");
    makeExecutable(pathExec);

    const result = resolveTexfoliaBinary({
      bundledPath: join(root, "extension", "bin", "texfolia"),
      envPath: pathBin,
      platform: "linux",
    });

    expect(result).toEqual({ command: pathExec, source: "path" });
  });

  test("bundledBinaryPath uses texfolia.exe on Windows", () => {
    expect(bundledBinaryPath("ext", "win32")).toBe(
      join("ext", "bin", "texfolia.exe"),
    );
  });

  test("falls back to workspace node_modules/.bin before PATH", () => {
    const root = makeTempDir();
    const wsBin = join(root, "node_modules", ".bin");
    const pathBin = join(root, "path-bin");
    mkdirSync(wsBin, { recursive: true });
    mkdirSync(pathBin, { recursive: true });

    const wsExec = join(wsBin, "texfolia");
    makeExecutable(wsExec);
    makeExecutable(join(pathBin, "texfolia"));

    const result = resolveTexfoliaBinary({
      workspaceFolders: [root],
      envPath: pathBin,
      platform: "linux",
    });

    expect(result).toEqual({ command: wsExec, source: "workspace" });
  });

  test("falls back to PATH when workspace binary is absent", () => {
    const root = makeTempDir();
    const pathBin = join(root, "path-bin");
    mkdirSync(pathBin, { recursive: true });
    const pathExec = join(pathBin, "texfolia");
    makeExecutable(pathExec);

    const result = resolveTexfoliaBinary({
      workspaceFolders: [root],
      envPath: `/nonexistent${delimiter}${pathBin}`,
      platform: "linux",
    });

    expect(result).toEqual({ command: pathExec, source: "path" });
  });

  test("returns undefined when texfolia is not found anywhere", () => {
    const root = makeTempDir();
    const result = resolveTexfoliaBinary({
      workspaceFolders: [root],
      envPath: "/nonexistent-dir-for-texfolia",
      platform: "linux",
    });

    expect(result).toBeUndefined();
  });
});

describe("buildServerArgs", () => {
  test("passes lsp --stdio by default", () => {
    expect(buildServerArgs("")).toEqual(["lsp", "--stdio"]);
  });

  test("passes --config when configPath is set", () => {
    expect(buildServerArgs("texfolia.toml", "/repo")).toEqual([
      "lsp",
      "--stdio",
      "--config",
      "/repo/texfolia.toml",
    ]);
  });
});
