import { handlers } from "~/features/mcp/mcp-http.server";
import { apiRoute } from "~/lib/api-route.server";

export const GET = apiRoute(handlers.GET);
export const POST = apiRoute(handlers.POST);
export const DELETE = apiRoute(handlers.DELETE);
