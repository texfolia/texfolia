import { handleRequest } from "virtual:solid-ssr-handler";

import { createWebWorker } from "~/worker-runtime";

export {
  CompileUsage,
  ProjectAgents,
  ProjectBuilds,
  ProjectCollaboration,
} from "~/worker-runtime";

export default createWebWorker((request, nonce) =>
  handleRequest(request, { nonce }),
);
