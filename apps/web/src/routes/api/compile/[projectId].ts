import { handlers } from "~/features/compile/project-compile-http.server";
import { apiHandler } from "~/lib/web-request.server";

export const GET = apiHandler(handlers.GET);
export const POST = apiHandler(handlers.POST);
export const PATCH = apiHandler(handlers.PATCH);
