import { apiRoute } from "~/server/api-route.server";
import { handlers } from "~/server/compile/project-compile-http.server";

export const GET = apiRoute(handlers.GET);
export const POST = apiRoute(handlers.POST);
export const PATCH = apiRoute(handlers.PATCH);
