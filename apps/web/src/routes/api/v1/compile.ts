import { handlers } from "~/features/compile/public-http.server";
import { apiHandler } from "~/lib/web-request.server";

export const POST = apiHandler(handlers.POST);
