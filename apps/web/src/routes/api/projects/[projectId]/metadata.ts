import { handlers } from "~/features/projects/metadata-http.server";
import { apiHandler } from "~/lib/web-request.server";

export const GET = apiHandler(handlers.GET);
