import { apiRoute } from "~/server/api-route.server";
import { handlers } from "~/server/collaboration/socket-http.server";

export const GET = apiRoute(handlers.GET);
