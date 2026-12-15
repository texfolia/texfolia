import { handlers } from "~/features/billing/usage-runs-http.server";
import { apiHandler } from "~/lib/web-request.server";

export const GET = apiHandler(handlers.GET);
