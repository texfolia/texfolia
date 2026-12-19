import { apiRoute } from "~/server/api-route.server";
import { handlers } from "~/server/mcp/mcp-http.server";

export const GET = apiRoute(handlers.GET);
export const POST = apiRoute(handlers.POST);
export const DELETE = apiRoute(handlers.DELETE);
