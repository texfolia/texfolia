import { handlers } from "~/features/ai/assistant-http.server";
import { apiHandler } from "~/lib/web-request.server";

export const GET = apiHandler(handlers.GET);
export const POST = apiHandler(handlers.POST);
export const DELETE = apiHandler(handlers.DELETE);
