import type { Db } from "@texfolia/db";
import { CONFIG_FILENAME } from "@texfolia/latex";
import { parseConfig } from "@texfolia/lint";

import type { SourceBucket } from "#/lib/storage/server";

import { projectNodePaths } from "./paths";
import { projectSettings } from "./project-config";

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
 * defaults. A file that isn't valid gives the defaults.
 */
export async function savedProjectSettings(
  bucket: Pick<SourceBucket, "get">,
  configKey: string | null | undefined,
) {
  const object = configKey ? await bucket.get(configKey) : null;
  const config = object ? parseConfig(await object.text()).config : undefined;
  return projectSettings(config);
}
