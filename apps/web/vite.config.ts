import { cloudflare } from "@cloudflare/vite-plugin";
import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { fileRoutes } from "filesystem-routing/vite";
import { defineConfig } from "vite";

// Lazy routes load after Vite's initial scan. Re-optimizing mid-render
// reloads the Worker and breaks Solid's hydration owner chain.
const routeDependencies = [
  "@better-auth/oauth-provider/client",
  "@better-auth/stripe/client",
  "@codemirror/commands",
  "@codemirror/language",
  "@codemirror/lint",
  "@codemirror/search",
  "@codemirror/state",
  "@codemirror/view",
  "@texfolia/codemirror-lang-latex > @lezer/common",
  "@lezer/highlight",
  "@texfolia/codemirror-lang-latex > @lezer/lr",
  "@replit/codemirror-vim",
  "@tanstack/hotkeys",
  "better-auth/client",
  "better-auth/client/plugins",
  "diff",
  "dockview",
  "katex",
  "lib0/decoding",
  "lib0/encoding",
  "pdfjs-dist",
  "valibot",
  "y-codemirror.next",
  "y-indexeddb",
  "y-protocols/awareness",
  "yjs",
];

export default defineConfig({
  environments: {
    ssr: {
      optimizeDeps: {
        include: [
          ...routeDependencies,
          "@solidjs/router/fs",
          "@solidjs/web/server-functions",
          "@solidjs/web/storage",
          "@solidjs/web",
          "solid-js",
        ],
      },
    },
  },
  plugins: [
    cloudflare({
      viteEnvironment: {
        name: "ssr",
      },
    }),
    fileRoutes({
      types: true,
    }),
    solid({
      start: true,
      ssr: true,
      serverFunctions: true,
    }),
    tailwindcss(),
  ],
  optimizeDeps: {
    include: routeDependencies,
    exclude: ["@ui-sdk/core"],
  },
});
