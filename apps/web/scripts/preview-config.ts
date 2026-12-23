import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { readBuildOutput } from "@cloudflare/build-output-utils";
import { convertToWranglerConfig } from "@cloudflare/config";

const output = await readBuildOutput(process.cwd());
const { config, bundleDir, assetsDir } = output.workers.default;
if (!bundleDir || !assetsDir || !config.manifest) {
  throw new Error("Build the web Worker before previewing it.");
}

// Wrangler cannot run the Workers AI binding offline. It also reads only the
// required secrets from an env file, which would leave out optional integrations.
const {
  ai: _ai,
  secrets: _secrets,
  ...local
} = convertToWranglerConfig({ worker: config });
await writeFile(
  ".cloudflare/wrangler.preview.json",
  JSON.stringify({
    ...local,
    main: join(bundleDir, config.manifest.mainModule),
    assets: { ...local.assets, binding: "ASSETS", directory: assetsDir },
    services: [
      ...(("services" in local && Array.isArray(local.services)
        ? local.services
        : []) as Array<{ binding: string; service: string }>),
      { binding: "DURABLE_STREAMS", service: "texfolia-web-streams" },
    ].filter(
      (entry, index, list) =>
        list.findIndex((item) => item.binding === entry.binding) === index,
    ),
  }),
);
