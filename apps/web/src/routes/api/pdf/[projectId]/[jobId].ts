import { apiRoute } from "~/lib/api-route.server";
import { handlers } from "~/lib/compile/pdf-http.server";

export const GET = apiRoute(handlers.GET);
