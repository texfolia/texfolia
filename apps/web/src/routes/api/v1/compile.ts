import { apiRoute } from "~/lib/api-route.server";
import { handlers } from "~/lib/compile/public-http.server";

export const POST = apiRoute(handlers.POST);
