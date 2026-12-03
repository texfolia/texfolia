import { existsSync } from "node:fs";
import { createRequire } from "node:module";

/**
 * Platform package table matching the 8 release targets:
 * linux x64/arm64 (glibc & musl), macOS x64/arm64, Windows x64/arm64.
 */
export const PLATFORM_PACKAGES = {
  "darwin-arm64": { pkg: "@texfolia/cli-darwin-arm64", bin: "texfolia" },
  "darwin-x64": { pkg: "@texfolia/cli-darwin-x64", bin: "texfolia" },
  "linux-arm64-gnu": {
    pkg: "@texfolia/cli-linux-arm64-gnu",
    bin: "texfolia",
  },
  "linux-arm64-musl": {
    pkg: "@texfolia/cli-linux-arm64-musl",
    bin: "texfolia",
  },
  "linux-x64-gnu": { pkg: "@texfolia/cli-linux-x64-gnu", bin: "texfolia" },
  "linux-x64-musl": { pkg: "@texfolia/cli-linux-x64-musl", bin: "texfolia" },
  "win32-arm64": {
    pkg: "@texfolia/cli-win32-arm64-msvc",
    bin: "texfolia.exe",
  },
  "win32-x64": { pkg: "@texfolia/cli-win32-x64-msvc", bin: "texfolia.exe" },
};

/** Detects whether the current Linux runtime uses musl libc rather than glibc. */
export function isMusl(
  platform = process.platform,
  report = process.report?.getReport?.(),
) {
  if (platform !== "linux") return false;
  const header =
    report && typeof report === "object" && "header" in report
      ? report.header
      : undefined;
  if (header && typeof header === "object" && "glibcVersionRuntime" in header) {
    return !header.glibcVersionRuntime;
  }
  return (
    existsSync("/lib/ld-musl-x86_64.so.1") ||
    existsSync("/lib/ld-musl-aarch64.so.1")
  );
}

/** Returns the platform package descriptor for `(platform, arch, musl)`. */
export function platformPackage(
  platform = process.platform,
  arch = process.arch,
  musl = isMusl(platform),
) {
  const key =
    platform === "linux"
      ? `${platform}-${arch}-${musl ? "musl" : "gnu"}`
      : `${platform}-${arch}`;
  return PLATFORM_PACKAGES[key];
}

/** Resolves the path to the native `texfolia` binary. */
export function resolveBinary({
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  musl = isMusl(platform),
  resolve = createRequire(import.meta.url).resolve,
} = {}) {
  if (env.TEXFOLIA_BINARY) return env.TEXFOLIA_BINARY;

  const target = platformPackage(platform, arch, musl);
  if (!target) {
    throw new Error(
      `Unsupported platform for texfolia: ${platform} ${arch}. ` +
        `Download a binary from https://github.com/texfolia/texfolia/releases or set TEXFOLIA_BINARY.`,
    );
  }

  try {
    return resolve(`${target.pkg}/${target.bin}`);
  } catch {
    throw new Error(
      `Could not find the texfolia native binary (${target.pkg}). ` +
        `Make sure optional dependencies were installed, or set TEXFOLIA_BINARY.`,
    );
  }
}
