import { isNotFound, isRedirect } from "@tanstack/react-router";
import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { getSessionCookie } from "better-auth/cookies";

import { RequestError, requestErrorAdapter } from "#lib/request-error.ts";
import { requestServices } from "#lib/server/services.ts";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** These check the origin themselves, and answer clients that have none. */
const isAuthRequest = (pathname: string) =>
  pathname.startsWith("/api/auth/") || pathname.startsWith("/.well-known/");
const usesBearerTokens = (pathname: string) => pathname === "/mcp";

/** Refuses changes that another site makes with the person's cookies. */
const sameOrigin = createCsrfMiddleware({
  filter: ({ handlerType, request, pathname }) =>
    handlerType === "serverFn" ||
    (!SAFE_METHODS.has(request.method) &&
      !isAuthRequest(pathname) &&
      !usesBearerTokens(pathname)),
});

const services = createMiddleware().server(
  async ({ next, request, pathname, handlerType }) => {
    setResponseHeader("X-Content-Type-Options", "nosniff");
    setResponseHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    setResponseHeader("X-Frame-Options", "SAMEORIGIN");
    const context = await requestServices();
    const session =
      isAuthRequest(pathname) || !getSessionCookie(request)
        ? null
        : await context.auth.api.getSession({ headers: request.headers });
    try {
      return await next({ context: { ...context, user: session?.user } });
    } catch (cause) {
      if (handlerType !== "serverFn" && cause instanceof RequestError)
        return Response.json(
          { message: cause.message },
          { status: cause.status },
        );
      throw cause;
    }
  },
);

/** Keeps the details of unexpected failures out of the browser. */
const refusalsOnly = createMiddleware({ type: "function" }).server(
  async ({ next }) => {
    try {
      return await next();
    } catch (cause) {
      if (
        cause instanceof RequestError ||
        isRedirect(cause) ||
        isNotFound(cause)
      )
        throw cause;
      console.error(cause);
      // eslint-disable-next-line preserve-caught-error -- it would reach the browser
      throw new Error("Something went wrong");
    }
  },
);

export const startInstance = createStart(() => ({
  serializationAdapters: [requestErrorAdapter],
  requestMiddleware: [sameOrigin, services],
  functionMiddleware: [refusalsOnly],
}));
