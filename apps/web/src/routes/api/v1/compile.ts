import { apiRoute } from "~/server/api-route.server";
import { handlers } from "~/server/compile/public-http.server";

export const POST = apiRoute(handlers.POST);
