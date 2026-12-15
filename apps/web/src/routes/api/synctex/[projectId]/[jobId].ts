import { apiRoute } from "~/lib/api-route.server";
import { handlers } from "~/lib/compile/synctex-http.server";

export const GET = apiRoute(handlers.GET);
