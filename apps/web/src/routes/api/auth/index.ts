import { handlers } from "~/lib/auth/auth-http.server";
import { apiHandler } from "~/lib/web-request.server";

export const GET = apiHandler(handlers.GET);
export const POST = apiHandler(handlers.POST);
