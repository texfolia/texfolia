import { apiRoute } from "~/lib/api-route.server";
import { handlers } from "~/lib/billing/usage-http.server";

export const GET = apiRoute(handlers.GET);
