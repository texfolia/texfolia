import { handlers } from "~/features/billing/usage-runs-http.server";
import { apiRoute } from "~/lib/api-route.server";

export const GET = apiRoute(handlers.GET);
