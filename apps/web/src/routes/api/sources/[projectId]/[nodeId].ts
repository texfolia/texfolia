import { apiRoute } from "~/server/api-route.server";
import { handlers } from "~/server/projects/source-http.server";

export const GET = apiRoute(handlers.GET);
