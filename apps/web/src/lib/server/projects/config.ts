import type { S3Client } from "@aws-sdk/client-s3";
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

import { RequestError } from "#lib/request-error.ts";
import { readDocument, writeFile } from "#lib/server/collaboration.ts";
import type { Db } from "#lib/server/db/index.ts";
import { project } from "#lib/server/db/schema.ts";
import {
  listProjectNodes,
  normalizeRelativePath,
  pickMainFile,
  type ProjectNodeWithPath,
} from "#lib/server/projects/tree.ts";

export const projectConfigPatchSchema = v.object({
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

/** What the project's TOML says to build, or the defaults for its files. */
export async function compileSettings(
  nodes: ProjectNodeWithPath[],
  rawText: string,
) {
  const compile = rawText
    ? (await parseProjectConfigText(rawText)).config?.compile
    : undefined;
  return {
    engine: compile?.engine ?? "pdflatex",
    mainFile: compile?.main ?? pickMainFile(nodes)?.path ?? "main.tex",
  };
}

export async function loadProjectConfig(
  db: Db,
  sources: S3Client,
  projectId: string,
  preloadedNodes?: ProjectNodeWithPath[],
) {
  const nodes = preloadedNodes ?? (await listProjectNodes(db, projectId));
  const configNode = nodes.find(
    (node) => node.kind === "text" && node.path === CONFIG_FILENAME,
  );
  const document = configNode
    ? await readDocument(db, sources, projectId, configNode)
    : null;
  const rawText = document?.text ?? "";

  return {
    ...(await compileSettings(nodes, rawText)),
    rawText,
    /** Null when the project has no configuration file. */
    revision: document?.revision ?? null,
  };
}

export async function updateProjectConfig(
  db: Db,
  sources: S3Client,
  projectId: string,
  patch: v.InferOutput<typeof projectConfigPatchSchema>,
) {
  if (patch.engine !== undefined || patch.mainFile !== undefined) {
    const mainFile =
      patch.mainFile === undefined
        ? undefined
        : normalizeRelativePath(patch.mainFile);
    if (mainFile === null)
      throw new RequestError(400, "Main file must be a valid relative path");

    const current = await loadProjectConfig(db, sources, projectId);
    let nextText = current.rawText;
    try {
      if (patch.engine !== undefined) {
        nextText = applyConfigEdit(
          nextText,
          editConfig(nextText, ["compile", "engine"], patch.engine),
        );
      }
      if (mainFile !== undefined) {
        nextText = applyConfigEdit(
          nextText,
          editConfig(nextText, ["compile", "main"], mainFile),
        );
      }
    } catch (error) {
      if (error instanceof ConfigEditError)
        throw new RequestError(400, error.message);
      throw error;
    }

    const { config, diagnostics } = await parseProjectConfigText(nextText);
    if (!config)
      throw new RequestError(
        400,
        diagnostics[0]?.message ?? "Resulting texfolia.toml failed validation",
      );

    if (nextText !== current.rawText || current.revision === null)
      await writeFile(db, sources, projectId, {
        path: CONFIG_FILENAME,
        content: nextText,
        revision: current.revision,
      });
  }

  if (patch.name !== undefined) {
    await db
      .update(project)
      .set({ name: patch.name, updatedAt: new Date() })
      .where(eq(project.id, projectId));
  }
}
