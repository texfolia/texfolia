import { apiRoute } from "~/lib/api-route.server";
import { handlers } from "~/lib/projects/source-http.server";

export const GET = apiRoute(handlers.GET);
