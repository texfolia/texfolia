import { apiRoute } from "~/lib/api-route.server";
import { handlers } from "~/lib/collaboration/socket-http.server";

export const GET = apiRoute(handlers.GET);
