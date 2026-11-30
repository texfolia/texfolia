import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

import { assertLocalEnvironment } from "../../scripts/local-environment.mts";
import { dockviewThemes } from "./scripts/vite-dockview-themes";
import { emacsKeymap } from "./scripts/vite-emacs-keymap";

const localSettings = [
  "COMPILER_TOKEN",
  "S3_ENDPOINT_URL_S3",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
  "S3_REGION",
  "SOURCES_BUCKET",
  "ARTIFACTS_BUCKET",
];

export default defineConfig(({ command, mode }) => {
  const localEnv = command === "serve" ? loadEnv(mode, process.cwd(), "") : {};
  if (command === "serve") assertLocalEnvironment(localEnv);
  const localBindings = Object.fromEntries(
    localSettings.flatMap((name) =>
      localEnv[name] ? [[name, localEnv[name]]] : [],
    ),
  );
  return {
    envPrefix: ["VITE_", "PUBLIC_"],
    resolve: { tsconfigPaths: true },
    plugins: [
      devtools(),
      cloudflare({
        viteEnvironment: { name: "ssr" },
        remoteBindings: false,
        config: (worker) => ({ vars: { ...worker.vars, ...localBindings } }),
      }),
      dockviewThemes(),
      tailwindcss(),
      tanstackStart(),
      viteReact(),
      emacsKeymap(),
    ],
  };
});
