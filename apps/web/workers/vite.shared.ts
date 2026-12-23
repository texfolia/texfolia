import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig, type EnvironmentOptions } from "vite";

import { localPorts } from "../cloudflare.shared.ts";

/**
 * Resolves packages the way SvelteKit's Cloudflare adapter does for the web
 * Worker. Cloudflare keeps the `browser` condition only for old projects, and
 * the AWS SDK mixes incompatible builds with it.
 */
function withoutBrowserCondition({
  resolve,
  optimizeDeps,
}: EnvironmentOptions) {
  const server = (condition: string) => condition !== "browser";
  if (resolve?.conditions)
    resolve.conditions = resolve.conditions.filter(server);
  const dependencies = optimizeDeps?.rolldownOptions?.resolve;
  if (dependencies?.conditionNames)
    dependencies.conditionNames = dependencies.conditionNames.filter(server);
}

/** The Vite configuration of the Workers behind the web Worker. */
export function internalWorker(name: keyof typeof localPorts) {
  const listen = { port: localPorts[name], strictPort: true };
  return defineConfig({
    envDir: import.meta.dirname + "/..",
    server: listen,
    preview: listen,
    plugins: [
      // Debuggers attach here, so each Worker needs its own port too.
      cloudflare({ inspectorPort: localPorts[name] + 4048 }),
      {
        name: "texfolia-worker-conditions",
        config: {
          order: "post",
          handler: ({ environments = {} }) =>
            Object.values(environments).forEach(withoutBrowserCondition),
        },
      },
    ],
  });
}
