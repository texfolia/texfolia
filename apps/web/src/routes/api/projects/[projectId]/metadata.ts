import { handlers } from "~/features/projects/metadata-http.server";
import { apiRoute } from "~/lib/api-route.server";

export const GET = apiRoute(handlers.GET);
