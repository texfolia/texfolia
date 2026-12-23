import { createAuth } from "../../src/lib/server/auth.ts";
import { connectToRoom } from "../../src/lib/server/collaboration/connect.ts";
import { withDb } from "../../src/lib/server/db/index.ts";

export { ProjectCollaboration } from "../../src/lib/server/collaboration/room.ts";

const ROOM = /^\/api\/collaboration\/([^/]+)\/([^/]+)$/;
const SHARE_COOKIE = /(?:^|;\s*)texfolia_share=([^;]+)/;

/**
 * SvelteKit's development server cannot accept WebSockets, so Vite sends them
 * here. This does what the web Worker's route does once it is built.
 */
export default {
  async fetch(request) {
    const room = ROOM.exec(new URL(request.url).pathname);
    if (!room || request.headers.get("Upgrade") !== "websocket")
      return new Response("Not found", { status: 404 });
    const share = SHARE_COOKIE.exec(request.headers.get("Cookie") ?? "");
    return withDb(async (db) => {
      const session = await createAuth(db).api.getSession({
        headers: request.headers,
      });
      return connectToRoom(
        db,
        request,
        { projectId: room[1]!, nodeId: room[2]! },
        {
          userId: session?.user.id ?? null,
          shareToken: share ? decodeURIComponent(share[1]!) : null,
        },
      );
    });
  },
} satisfies ExportedHandler;
