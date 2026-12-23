export { ProjectCollaboration } from "../../src/lib/server/collaboration/room.ts";

/** Rooms are reached through the web Worker, which authorizes each connection. */
export default {
  fetch: () => new Response("Not found", { status: 404 }),
} satisfies ExportedHandler;
