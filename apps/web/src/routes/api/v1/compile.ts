import { handlers } from "~/features/compile/public-http.server";
import { apiRoute } from "~/lib/api-route.server";

export const POST = apiRoute(handlers.POST);
