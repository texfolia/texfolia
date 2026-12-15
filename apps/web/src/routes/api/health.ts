import { apiRoute } from "~/lib/api-route.server";
import { handlers } from "~/lib/health-http.server";

export const GET = apiRoute(handlers.GET);
