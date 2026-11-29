import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

import { assertLocalEnvironment } from "../../scripts/local-environment.mts";
import { dockviewThemes } from "./scripts/vite-dockview-themes";
import { emacsKeymap } from "./scripts/vite-emacs-keymap";

// The repository's .env.local configures MinIO for the app and the compiler.
const storageSettings = [
  "S3_ENDPOINT",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "S3_REGION",
  "SOURCES_BUCKET",
  "ARTIFACTS_BUCKET",
];

export default defineConfig(({ command, mode }) => {
  const shared = loadEnv(mode, new URL("../..", import.meta.url).pathname, "");
  const storage =
    command === "serve"
      ? Object.fromEntries(
          storageSettings.flatMap((name) =>
            shared[name] ? [[name, shared[name]]] : [],
          ),
        )
      : {};
  if (command === "serve")
    assertLocalEnvironment({
      ...storage,
      ...loadEnv(mode, process.cwd(), ""),
      ...process.env,
    });
  return {
    envPrefix: ["VITE_", "PUBLIC_"],
    resolve: { tsconfigPaths: true },
    plugins: [
      devtools(),
      cloudflare({
        viteEnvironment: { name: "ssr" },
        remoteBindings: false,
        config: (worker) => ({ vars: { ...worker.vars, ...storage } }),
      }),
      dockviewThemes(),
      tailwindcss(),
      tanstackStart(),
      viteReact(),
      emacsKeymap(),
    ],
  };
});
