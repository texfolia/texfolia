import { apiRoute } from "~/server/api-route.server";
import { handlers } from "~/server/billing/usage-http.server";

export const GET = apiRoute(handlers.GET);
