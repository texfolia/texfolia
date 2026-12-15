import { handlers } from "~/features/collaboration/socket-http.server";
import { apiHandler } from "~/lib/web-request.server";

export const GET = apiHandler(handlers.GET);
