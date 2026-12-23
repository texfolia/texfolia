import { getRequestEvent, query } from "$app/server";
import { error } from "@sveltejs/kit";

import { agentCatalog } from "#lib/server/agent/catalog.ts";

export const agentModels = query(async () => {
  if (!getRequestEvent().locals.user) error(401, "Unauthorized");
  return (await agentCatalog()).map(({ id, label }) => ({ value: id, label }));
});
