import { parseConfig } from "@texfolia/lint";

import type { SourceBucket } from "~/lib/storage/server";

import { projectSettings } from "./project-config";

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
