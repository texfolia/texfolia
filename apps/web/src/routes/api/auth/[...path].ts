import { apiRoute } from "~/lib/api-route.server";
import { handlers } from "~/lib/auth/auth-http.server";

export const GET = apiRoute(handlers.GET);
export const POST = apiRoute(handlers.POST);
