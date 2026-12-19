import { apiRoute } from "~/server/api-route.server";
import { handlers } from "~/server/settings/account-settings-http.server";

export const GET = apiRoute(handlers.GET);
export const PUT = apiRoute(handlers.PUT);
