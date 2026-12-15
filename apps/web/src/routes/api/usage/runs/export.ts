import { apiRoute } from "~/lib/api-route.server";
import { handlers } from "~/lib/billing/usage-runs-http.server";

export const GET = apiRoute(handlers.GET);
