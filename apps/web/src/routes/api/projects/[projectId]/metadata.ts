import { apiRoute } from "~/server/api-route.server";
import { handlers } from "~/server/projects/metadata-http.server";

export const GET = apiRoute(handlers.GET);
