import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { FontaineTransform } from "fontaine";
import { defineConfig, loadEnv } from "vite";

import { assertLocalEnvironment } from "../../scripts/local-environment.mts";
import { configSchema } from "./scripts/vite-config-schema.ts";
import { dockviewThemes } from "./scripts/vite-dockview-themes.ts";
import { emacsKeymap } from "./scripts/vite-emacs-keymap.ts";
import {
  assertEnv,
  authEnvNames,
  browserAuthEnvNames,
} from "./src/lib/auth-env.ts";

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
  if (command === "serve") {
    assertLocalEnvironment(localEnv);
    // Fail here, not on the first sign-in, when .env lacks sign-in settings.
    assertEnv(localEnv, [...authEnvNames, ...browserAuthEnvNames]);
  }
  const localBindings = Object.fromEntries(
    localSettings.flatMap((name) =>
      localEnv[name] ? [[name, localEnv[name]]] : [],
    ),
  );
  return {
    envPrefix: ["VITE_", "PUBLIC_"],
    // Harper finds its WebAssembly binary next to its module, which
    // pre-bundling would move.
    optimizeDeps: { exclude: ["harper.js"] },
    resolve: { tsconfigPaths: true },
    plugins: [
      devtools(),
      cloudflare({
        viteEnvironment: { name: "ssr" },
        remoteBindings: false,
        config: (worker) => ({ vars: { ...worker.vars, ...localBindings } }),
      }),
      dockviewThemes(),
      configSchema(),
      // Metric-matched fallback faces ("Noto Sans Variable fallback", ...),
      // named in the --font-* stacks in src/styles.css. It must run before
      // Tailwind, which inlines the Fontsource @imports it reads. It emits one
      // face per Unicode subset; the Latin one comes last, so it wins.
      FontaineTransform.vite({
        fallbacks: {
          "Noto Sans Variable": ["Arial"],
          "Noto Serif Variable": ["Georgia"],
        },
        // KaTeX ships its own fonts; leave its faces alone.
        skipFontFaceGeneration: (name) => !name.startsWith("Noto "),
      }),
      tailwindcss(),
      tanstackStart(),
      viteReact(),
      emacsKeymap(),
    ],
  };
});
