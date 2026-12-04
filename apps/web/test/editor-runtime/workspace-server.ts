import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import { createServer } from "vite";

export function createWorkspaceServer({ backend }: { backend: URL }) {
  const webRoot = fileURLToPath(new URL("../../", import.meta.url));
  const script = "test/editor-runtime/browser.tsx";
  return createServer({
    configFile: false,
    root: webRoot,
    optimizeDeps: {
      entries: [script],
      // The spelling worker loads Harper. Found only when the worker starts,
      // it would make Vite reload the page mid-test.
      include: ["react-pdf", "harper.js", "harper.js/slimBinary"],
    },
    plugins: [
      tailwindcss(),
      {
        name: "workspace-fixture",
        configureServer(server) {
          server.middlewares.use((request, response, next) => {
            if (request.url !== "/") return next();
            response.setHeader("Content-Type", "text/html");
            response.end(
              `<!doctype html><html><body><div id="root"></div><script type="module" src="/${script}"></script></body></html>`,
            );
          });
        },
      },
    ],
    resolve: {
      alias: [
        {
          // Every server function the workspace calls; settings are browser code.
          find: /^#\/lib\/(?!settings\/).*\.functions$/,
          replacement: fileURLToPath(new URL("./rpc.ts", import.meta.url)),
        },
        { find: "#", replacement: `${webRoot}src` },
      ],
    },
    server: {
      host: "127.0.0.1",
      port: 0,
      forwardConsole: false,
      proxy: {
        "/fixture": backend.href,
        "/api": { target: backend.href, ws: true },
      },
    },
  });
}
