import { handlers } from "~/features/compile/project-compile-http.server";
import { apiRoute } from "~/lib/api-route.server";

export const GET = apiRoute(handlers.GET);
export const POST = apiRoute(handlers.POST);
export const PATCH = apiRoute(handlers.PATCH);
