import { error } from "@sveltejs/kit";

import { connectToRoom } from "#lib/server/collaboration/connect.ts";

import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ params, request, locals, cookies }) => {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
    error(426, "Expected WebSocket upgrade");
  return connectToRoom(locals.db, request, params, {
    userId: locals.user?.id ?? null,
    shareToken: cookies.get("texfolia_share") ?? null,
  });
};
