import { apiRoute } from "~/lib/api-route.server";
import { handlers } from "~/lib/projects/metadata-http.server";

export const GET = apiRoute(handlers.GET);
