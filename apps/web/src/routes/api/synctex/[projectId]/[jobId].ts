import { apiRoute } from "~/server/api-route.server";
import { handlers } from "~/server/compile/synctex-http.server";

export const GET = apiRoute(handlers.GET);
