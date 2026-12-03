import { accessSync, constants, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, isAbsolute, join, resolve } from "node:path";

export type ResolutionSource = "setting" | "workspace" | "path";

export interface ResolvedServer {
  command: string;
  source: ResolutionSource;
}

export interface ResolveOptions {
  configuredPath?: string;
  workspaceFolders?: readonly string[];
  envPath?: string;
  platform?: NodeJS.Platform;
  homeDir?: string;
}

function isExecutableFile(
  candidate: string,
  platform: NodeJS.Platform,
): boolean {
  try {
    const stats = statSync(candidate);
    if (!stats.isFile()) return false;
    if (platform === "win32") return true;
    accessSync(candidate, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function expandHome(input: string, home: string): string {
  if (input === "~") return home;
  if (input.startsWith("~/") || input.startsWith("~\\")) {
    return join(home, input.slice(2));
  }
  return input;
}

function candidateNames(platform: NodeJS.Platform): readonly string[] {
  return platform === "win32"
    ? ["texfolia.exe", "texfolia.cmd", "texfolia"]
    : ["texfolia"];
}

/**
 * Resolve the `texfolia` CLI binary in order:
 * 1. Explicit `texfolia.path` setting
 * 2. Workspace `node_modules/.bin/texfolia`
 * 3. `PATH` lookup
 */
export function resolveTexfoliaBinary(
  options: ResolveOptions,
): ResolvedServer | undefined {
  const platform = options.platform ?? process.platform;
  const home = options.homeDir ?? homedir();
  const workspaces = options.workspaceFolders ?? [];
  const configured = options.configuredPath?.trim() ?? "";

  if (configured.length > 0) {
    const expanded = expandHome(configured, home);
    const candidates = isAbsolute(expanded)
      ? [expanded]
      : workspaces.length > 0
        ? workspaces.map((folder) => resolve(folder, expanded))
        : [resolve(expanded)];

    for (const candidate of candidates) {
      if (isExecutableFile(candidate, platform)) {
        return { command: candidate, source: "setting" };
      }
    }
    return undefined;
  }

  const names = candidateNames(platform);

  for (const folder of workspaces) {
    for (const name of names) {
      const candidate = join(folder, "node_modules", ".bin", name);
      if (isExecutableFile(candidate, platform)) {
        return { command: candidate, source: "workspace" };
      }
    }
  }

  const envPath = options.envPath ?? process.env.PATH ?? "";
  for (const dir of envPath.split(delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = join(dir, name);
      if (isExecutableFile(candidate, platform)) {
        return { command: candidate, source: "path" };
      }
    }
  }

  return undefined;
}

/**
 * Build CLI arguments for `texfolia lsp`.
 */
export function buildServerArgs(
  configPath: string | undefined,
  workspaceFolder?: string,
): string[] {
  const args = ["lsp", "--stdio"];
  const trimmed = configPath?.trim() ?? "";
  if (trimmed.length > 0) {
    const resolved =
      !isAbsolute(trimmed) && workspaceFolder
        ? resolve(workspaceFolder, trimmed)
        : trimmed;
    args.push("--config", resolved);
  }
  return args;
}
