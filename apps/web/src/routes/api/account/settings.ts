import { apiRoute } from "~/lib/api-route.server";
import { handlers } from "~/lib/settings/account-settings-http.server";

export const GET = apiRoute(handlers.GET);
export const PUT = apiRoute(handlers.PUT);
