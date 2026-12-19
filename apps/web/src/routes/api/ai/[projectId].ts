import { handlers } from "~/server/agent/agent-http.server";
import { apiRoute } from "~/server/api-route.server";

export const GET = apiRoute(handlers.GET);
export const POST = apiRoute(handlers.POST);
export const DELETE = apiRoute(handlers.DELETE);
