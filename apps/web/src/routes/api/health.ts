import { apiRoute } from "~/server/api-route.server";
import { handlers } from "~/server/health-http.server";

export const GET = apiRoute(handlers.GET);
