import { handleRequest } from "virtual:solid-ssr-handler";

import { createWebWorker } from "~/server/worker-runtime";

if (import.meta.hot) {
  // Vite's SSR module runner clears evaluatedModules on program reload without
  // resetting the workerd isolate's globalThis, which makes Yjs warn as if two
  // copies were imported at once.
  import.meta.hot.on("vite:beforeFullReload", () => {
    delete (globalThis as Record<string, unknown>)["__ $YJS$ __"];
  });
}

export {
  CompileUsage,
  ProjectAgents,
  ProjectBuilds,
  ProjectCollaboration,
} from "~/server/worker-runtime";

export default createWebWorker((request, nonce) =>
  handleRequest(request, { nonce }),
);
