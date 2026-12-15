import { handlers } from "~/features/settings/account-settings-http.server";
import { apiRoute } from "~/lib/api-route.server";

export const GET = apiRoute(handlers.GET);
export const PUT = apiRoute(handlers.PUT);
