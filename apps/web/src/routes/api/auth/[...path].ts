import { apiRoute } from "~/server/api-route.server";

export const GET = apiRoute(({ request, context }) =>
  context.auth.handler(request),
);
export const POST = GET;
