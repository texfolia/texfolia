import { handlers } from "~/features/compile/pdf-http.server";
import { apiRoute } from "~/lib/api-route.server";

export const GET = apiRoute(handlers.GET);
