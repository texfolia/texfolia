import {
  applyConfigEdit,
  type CompileEngineName,
  compileEngines,
  type Config,
  CONFIG_FILENAME,
  ConfigEditError,
  type Diagnostic,
  editConfig,
} from "@texfolia/latex";
import { initLint, isLintReady, parseConfig } from "@texfolia/lint";
import { eq } from "drizzle-orm";
import * as v from "valibot";

import type { Db } from "#lib/server/db/index.ts";
import { project } from "#lib/server/db/schema.ts";
import {
  listProjectNodes,
  normalizeRelativePath,
  pickMainFile,
  type ProjectNodeWithPath,
  readNodeText,
  writeProjectFileByPath,
} from "#lib/server/projects/tree.ts";
import type { ObjectBucket } from "#lib/server/storage.ts";

export const DEFAULT_COMPILE_ENGINE: CompileEngineName = "pdflatex";
export const DEFAULT_MAIN_FILE = "main.tex";

export const projectConfigPatchSchema = v.object({
  name: v.optional(
    v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(160)),
  ),
  engine: v.optional(v.picklist(compileEngines)),
  mainFile: v.optional(
    v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(260)),
  ),
});

export type ProjectConfigPatch = v.InferOutput<typeof projectConfigPatchSchema>;

export interface ResolvedProjectConfig {
  /** Parsed `texfolia.toml` config, or empty object when absent/invalid. */
  config: Config;
  /** Effective engine (`[compile].engine` or default `"pdflatex"`). */
  engine: CompileEngineName;
  /** Effective main file (`[compile].main`, or picked from project tree). */
  mainFile: string;
  /** Configured `[compile].main` from `texfolia.toml`, if explicitly set. */
  configuredMainFile: string | undefined;
  /** Diagnostics reported by `@texfolia/lint` `parseConfig`. */
  diagnostics: Diagnostic[];
  /** Whether `texfolia.toml` exists in the project root. */
  hasConfigFile: boolean;
  /** Whether `texfolia.toml` parsed without errors (true when absent). */
  valid: boolean;
  /** Raw `texfolia.toml` text when present. */
  rawText: string;
}

async function ensureLintInitialized(): Promise<void> {
  if (!isLintReady()) {
    await initLint();
  }
}

export async function parseProjectConfigText(text: string): Promise<{
  config: Config;
  diagnostics: Diagnostic[];
  valid: boolean;
}> {
  await ensureLintInitialized();
  const result = parseConfig(text, CONFIG_FILENAME);
  return {
    config: result.config ?? {},
    diagnostics: result.diagnostics,
    valid: result.config !== undefined,
  };
}

/**
 * Resolves project toolchain settings authoritatively from root `texfolia.toml`.
 * No database mirrors or fallbacks are used.
 */
export async function loadProjectConfig(
  db: Db,
  sources: ObjectBucket,
  projectId: string,
  preloadedNodes?: ProjectNodeWithPath[],
): Promise<ResolvedProjectConfig> {
  const nodes = preloadedNodes ?? (await listProjectNodes(db, projectId));
  const configNode = nodes.find(
    (n) => n.kind === "text" && n.path === CONFIG_FILENAME,
  );

  let config: Config = {};
  let diagnostics: Diagnostic[] = [];
  let valid = true;
  let rawText = "";

  if (configNode) {
    rawText = await readNodeText(sources, configNode.objectKey);
    const parsed = await parseProjectConfigText(rawText);
    config = parsed.config;
    diagnostics = parsed.diagnostics;
    valid = parsed.valid;
  }

  const configuredMainFile = config.compile?.main;
  const picked = pickMainFile(nodes, configuredMainFile);
  const engine = config.compile?.engine ?? DEFAULT_COMPILE_ENGINE;
  const mainFile = configuredMainFile ?? picked?.path ?? DEFAULT_MAIN_FILE;

  return {
    config,
    engine,
    mainFile,
    configuredMainFile,
    diagnostics,
    hasConfigFile: Boolean(configNode),
    valid,
    rawText,
  };
}

/**
 * Updates project name (in PostgreSQL) and/or `[compile]` settings in
 * `texfolia.toml` using `@texfolia/latex`'s comment-preserving `editConfig`
 * and validates the resulting TOML with `@texfolia/lint`'s `parseConfig`.
 */
export async function updateProjectConfig(
  db: Db,
  sources: ObjectBucket,
  projectId: string,
  rawPatch: unknown,
  opts: {
    canRename?: boolean;
    onExternalWrite?: (nodeId: string, text: string) => void;
  } = {},
): Promise<
  | { ok: true; config: ResolvedProjectConfig; nameUpdated: boolean }
  | { ok: false; status: number; error: string }
> {
  const parsedPatch = v.safeParse(projectConfigPatchSchema, rawPatch);
  if (!parsedPatch.success) {
    return {
      ok: false,
      status: 400,
      error: parsedPatch.issues[0]?.message ?? "Invalid project configuration",
    };
  }
  const patch = parsedPatch.output;

  let nameUpdated = false;
  if (patch.name !== undefined) {
    if (opts.canRename === false) {
      return {
        ok: false,
        status: 403,
        error: "Only project owners can rename a project",
      };
    }
    await db
      .update(project)
      .set({ name: patch.name, updatedAt: new Date() })
      .where(eq(project.id, projectId));
    nameUpdated = true;
  }

  const wantsTomlUpdate =
    patch.engine !== undefined || patch.mainFile !== undefined;

  if (wantsTomlUpdate) {
    let normalizedMain: string | undefined;
    if (patch.mainFile !== undefined) {
      const norm = normalizeRelativePath(patch.mainFile);
      if (!norm) {
        return {
          ok: false,
          status: 400,
          error: "Main file must be a valid relative path",
        };
      }
      normalizedMain = norm;
    }

    const current = await loadProjectConfig(db, sources, projectId);
    let nextText = current.rawText;

    try {
      if (patch.engine !== undefined) {
        nextText = applyConfigEdit(
          nextText,
          editConfig(nextText, ["compile", "engine"], patch.engine),
        );
      }
      if (normalizedMain !== undefined) {
        nextText = applyConfigEdit(
          nextText,
          editConfig(nextText, ["compile", "main"], normalizedMain),
        );
      }
    } catch (err) {
      if (err instanceof ConfigEditError) {
        return { ok: false, status: 400, error: err.message };
      }
      throw err;
    }

    const verified = await parseProjectConfigText(nextText);
    if (!verified.valid) {
      return {
        ok: false,
        status: 400,
        error:
          verified.diagnostics[0]?.message ??
          "Resulting texfolia.toml failed validation",
      };
    }

    if (nextText !== current.rawText || !current.hasConfigFile) {
      await writeProjectFileByPath(
        db,
        sources,
        projectId,
        CONFIG_FILENAME,
        nextText,
        { onExternalWrite: opts.onExternalWrite },
      );
    }
  }

  const updated = await loadProjectConfig(db, sources, projectId);
  return { ok: true, config: updated, nameUpdated };
}
