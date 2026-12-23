import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

// Next.js exports the site to `out`. Vite packages that folder as the Worker's
// static assets and serves the result locally.
export default defineConfig({
  plugins: [cloudflare()],
  publicDir: "out",
  preview: { port: 4322, strictPort: true },
});
