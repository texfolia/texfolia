import type { Db } from "@texfolia/db";
import { project } from "@texfolia/db/schema";
import {
  applyConfigEdit,
  CONFIG_FILENAME,
  editConfig,
  parseConfig,
} from "@texfolia/latex";
import { eq } from "drizzle-orm";
import type * as v from "valibot";

import { encodeSource, type saveSourceSchema } from "#/lib/storage";
import type { SourceBucket } from "#/lib/storage/server";

import { lockProject } from "./access";
import { createProjectNode } from "./nodes.server";
import { projectNodePaths } from "./paths";
import {
  defaultLegacyProjectSettings,
  hasLegacySettings,
  legacyConfigEntries,
  type LegacyProjectSettings,
  projectSettings,
} from "./project-config";

/** Saves a file through the project's collaboration room, like an editor. */
export type SaveThroughRoom = (options: {
  userId: string;
  name?: string;
  data: v.InferOutput<typeof saveSourceSchema>;
}) => Promise<unknown>;

/**
 * Moves the settings a project's row still holds into its texfolia.toml, as
 * someone who can edit it, then resets the row to the defaults. A file that
 * isn't valid, or has unsaved edits, waits for the next try; until then the
 * row's settings keep applying under the file.
 */
export async function migrateLegacyProjectSettings({
  db,
  bucket,
  saveSource,
  userId,
  projectId,
}: {
  db: Db;
  bucket: SourceBucket;
  saveSource: SaveThroughRoom;
  userId: string;
  projectId: string;
}): Promise<boolean> {
  const row = await db.transaction(async (tx) => {
    const found = await lockProject({ tx, projectId, userId, access: "read" });
    return found.canWrite ? legacySettingsOf(found) : undefined;
  });
  if (!row || !hasLegacySettings(row)) return false;
  const nodes = await db.query.projectNode.findMany({
    where: { projectId, deletedAt: { isNull: true } },
  });
  const paths = projectNodePaths(nodes);
  const file = nodes.find((node) => paths.get(node.id) === CONFIG_FILENAME);
  const root = nodes.find((node) => paths.get(node.id) === "/");
  if ((file && file.kind !== "text") || (!file && !root)) return false;
  let text = "";
  if (file?.objectKey) {
    const object = await bucket.get(file.objectKey);
    if (!object) return false;
    text = await object.text();
  }
  const { config } = parseConfig(text);
  if (!config) return false;
  let next = text;
  for (const [path, value] of legacyConfigEntries(row, config))
    next = applyConfigEdit(next, editConfig(next, path, value));
  const content = encodeSource(new TextEncoder().encode(next));
  if (!file)
    await createProjectNode({
      db,
      ownerId: userId,
      bucket,
      data: {
        id: crypto.randomUUID(),
        projectId,
        parentId: root!.id,
        name: CONFIG_FILENAME,
        kind: "text",
        content,
      },
    });
  else if (next !== text)
    await saveSource({
      userId,
      name: "Texfolia",
      data: {
        projectId,
        nodeId: file.id,
        expectedObjectKey: file.objectKey,
        content,
      },
    });
  await resetLegacySettings(db, projectId, row);
  return true;
}

const legacySettingsOf = (
  row: LegacyProjectSettings,
): LegacyProjectSettings => ({
  formatIndent: row.formatIndent,
  formatWrap: row.formatWrap,
  formatWidth: row.formatWidth,
  spellcheckLanguage: row.spellcheckLanguage,
  grammarCheck: row.grammarCheck,
  mainFile: row.mainFile,
  engine: row.engine,
});

/** Resets the row, unless its settings changed since they were read. */
async function resetLegacySettings(
  db: Db,
  projectId: string,
  read: LegacyProjectSettings,
) {
  await db.transaction(async (tx) => {
    const current = await tx.query.project.findFirst({
      columns: {
        formatIndent: true,
        formatWrap: true,
        formatWidth: true,
        spellcheckLanguage: true,
        grammarCheck: true,
        mainFile: true,
        engine: true,
      },
      where: { id: projectId },
    });
    if (
      !current ||
      JSON.stringify(legacySettingsOf(current)) !== JSON.stringify(read)
    )
      return;
    await tx
      .update(project)
      .set(defaultLegacyProjectSettings)
      .where(eq(project.id, projectId));
  });
}

/** The saved texfolia.toml's object, if the project has one at its root. */
export async function savedConfigKey(db: Pick<Db, "query">, projectId: string) {
  const nodes = await db.query.projectNode.findMany({
    columns: {
      id: true,
      parentId: true,
      name: true,
      kind: true,
      objectKey: true,
    },
    where: { projectId, deletedAt: { isNull: true } },
  });
  const paths = projectNodePaths(nodes);
  return nodes.find(
    (node) => node.kind === "text" && paths.get(node.id) === CONFIG_FILENAME,
  )?.objectKey;
}

/**
 * The settings in effect for what's saved: the saved texfolia.toml over the
 * project's row. A file that isn't valid gives the row's settings.
 */
export async function savedProjectSettings(
  bucket: Pick<SourceBucket, "get">,
  configKey: string | null | undefined,
  legacy: LegacyProjectSettings,
) {
  const object = configKey ? await bucket.get(configKey) : null;
  const config = object ? parseConfig(await object.text()).config : undefined;
  return projectSettings(config, legacySettingsOf(legacy));
}
