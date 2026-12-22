import {
  applyConfigEdit,
  compileEngines,
  CONFIG_FILENAME,
  ConfigEditError,
  editConfig,
} from "@texfolia/latex";
import { initLint, parseConfig } from "@texfolia/lint";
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

const projectConfigPatchSchema = v.object({
  name: v.optional(
    v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(160)),
  ),
  engine: v.optional(v.picklist(compileEngines)),
  mainFile: v.optional(
    v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(260)),
  ),
});

export async function parseProjectConfigText(text: string) {
  await initLint();
  return parseConfig(text, CONFIG_FILENAME);
}

export async function loadProjectConfig(
  db: Db,
  sources: ObjectBucket,
  projectId: string,
  preloadedNodes?: ProjectNodeWithPath[],
) {
  const nodes = preloadedNodes ?? (await listProjectNodes(db, projectId));
  const configNode = nodes.find(
    (node) => node.kind === "text" && node.path === CONFIG_FILENAME,
  );
  const rawText = configNode
    ? await readNodeText(sources, configNode.objectKey)
    : "";
  const compile = configNode
    ? (await parseProjectConfigText(rawText)).config?.compile
    : undefined;

  return {
    engine: compile?.engine ?? "pdflatex",
    mainFile: compile?.main ?? pickMainFile(nodes)?.path ?? "main.tex",
    rawText,
    configNode,
  };
}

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
  | { ok: true; config: Awaited<ReturnType<typeof loadProjectConfig>> }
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

  if (patch.name !== undefined && opts.canRename === false) {
    return {
      ok: false,
      status: 403,
      error: "Only project owners can rename a project",
    };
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
    if (!verified.config) {
      return {
        ok: false,
        status: 400,
        error:
          verified.diagnostics[0]?.message ??
          "Resulting texfolia.toml failed validation",
      };
    }

    if (nextText !== current.rawText || !current.configNode) {
      const saved = await writeProjectFileByPath(
        db,
        sources,
        projectId,
        CONFIG_FILENAME,
        nextText,
        {
          expectedObjectKey: current.configNode?.objectKey ?? null,
          onExternalWrite: opts.onExternalWrite,
        },
      );
      if (!saved.ok) return saved;
    }
  }

  if (patch.name !== undefined) {
    await db
      .update(project)
      .set({ name: patch.name, updatedAt: new Date() })
      .where(eq(project.id, projectId));
  }

  return { ok: true, config: await loadProjectConfig(db, sources, projectId) };
}
