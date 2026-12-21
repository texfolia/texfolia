import { appendFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import adapter from "@sveltejs/adapter-cloudflare";
import { sveltekit } from "@sveltejs/kit/vite";
import { svelteDevtools } from "@sveltejs/vite-devtools-svelte";
import tailwindcss from "@tailwindcss/vite";
import { mdsvex } from "mdsvex";
import { build, defineConfig, searchForWorkspaceRoot } from "vite";

const cloudflare = adapter();
const workerBundle = new URL(
  "./.cloudflare/output/v1/workers/default/bundle/",
  import.meta.url,
);

export default defineConfig({
  server: {
    fs: {
      allow: [
        searchForWorkspaceRoot(import.meta.dirname),
        fileURLToPath(
          new URL("../../packages/lint/dist/wasm", import.meta.url),
        ),
        fileURLToPath(new URL("../../packages/fmt/dist/wasm", import.meta.url)),
      ],
    },
  },
  plugins: [
    svelteDevtools(),
    mdsvex(),
    tailwindcss(),
    sveltekit({
      compilerOptions: {
        // Force runes mode for the project, except for libraries. Can be removed in svelte 6.
        runes: ({ filename }) =>
          filename.split(/[/\\]/).includes("node_modules") ? undefined : true,
      },
      adapter: {
        ...cloudflare,
        async adapt(builder) {
          await cloudflare.adapt(builder);
          // Compile the room separately so SvelteKit's Node route analysis
          // never needs to instantiate Cloudflare's DurableObject base class.
          await build({
            configFile: false,
            root: import.meta.dirname,
            ssr: {
              noExternal: true,
              resolve: { conditions: ["workerd", "worker", "module"] },
            },
            build: {
              ssr: "src/lib/server/collaboration/room.ts",
              outDir: fileURLToPath(workerBundle),
              emptyOutDir: false,
              rolldownOptions: {
                platform: "neutral",
                external: ["cloudflare:workers"],
                output: { entryFileNames: "collaboration.js" },
              },
            },
          });
          await appendFile(
            new URL("index.js", workerBundle),
            '\nexport { ProjectCollaboration } from "./collaboration.js";\n',
          );
        },
      },
    }),
  ],
  devtools: { apply: "serve", clientAuth: true },
});
