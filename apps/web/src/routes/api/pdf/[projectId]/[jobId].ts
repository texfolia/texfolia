import { apiRoute } from "~/server/api-route.server";
import { handlers } from "~/server/compile/pdf-http.server";

export const GET = apiRoute(handlers.GET);
