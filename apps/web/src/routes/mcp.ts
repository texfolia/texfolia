import { handlers } from "~/features/mcp/mcp-http.server";
import { apiHandler } from "~/lib/web-request.server";

export const GET = apiHandler(handlers.GET);
export const POST = apiHandler(handlers.POST);
export const DELETE = apiHandler(handlers.DELETE);
