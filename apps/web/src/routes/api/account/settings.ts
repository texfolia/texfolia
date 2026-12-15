import { handlers } from "~/features/settings/account-settings-http.server";
import { apiHandler } from "~/lib/web-request.server";

export const GET = apiHandler(handlers.GET);
export const PUT = apiHandler(handlers.PUT);
