import { handlers } from "~/features/ai/assistant-http.server";
import { apiRoute } from "~/lib/api-route.server";

export const GET = apiRoute(handlers.GET);
export const POST = apiRoute(handlers.POST);
export const DELETE = apiRoute(handlers.DELETE);
