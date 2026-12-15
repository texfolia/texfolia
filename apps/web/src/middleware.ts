import type { StartMiddleware } from "@solidjs/vite-plugin";
import { reportRequestFailure } from "@solidjs/web";
import { createAPIHandler } from "filesystem-routing/api";
import routes from "virtual:file-routes";

import { serveOAuthMetadata } from "~/features/mcp/metadata.server";
import { readShareCookie } from "~/features/sharing/share-cookie.server";
import type { readSession } from "~/lib/auth/session";
import { hasSessionCookie } from "~/lib/auth/session-cookie";
import { authSearch } from "~/lib/auth/sign-in-search";
import {
  withWebRequest,
  type WebRequestContext,
} from "~/lib/web-request.server";

declare module "@solidjs/web" {
  interface RequestEventLocals {
    web: WebRequestContext;
    session?: ReturnType<typeof readSession>;
  }
}

const handleFailures: StartMiddleware = async (event, next) => {
  try {
    return await next();
  } catch (error) {
    reportRequestFailure(error, event);
    return new Response("Something went wrong on our side. Try again.", {
      status: 500,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
};

const webRequest: StartMiddleware = (event, next) =>
  withWebRequest((context) => {
    event.locals.web = context;
    return next();
  });

const oauthMetadata: StartMiddleware = (event, next) => {
  const { request } = event;
  if (
    request.method !== "GET" ||
    !new URL(request.url).pathname.startsWith("/.well-known/")
  )
    return next();
  return serveOAuthMetadata(request, event.locals.web.auth);
};

function isSignedInSection(pathname: string) {
  return (
    pathname === "/projects" ||
    pathname === "/projects/" ||
    pathname === "/settings" ||
    pathname.startsWith("/project/") ||
    pathname.startsWith("/settings/")
  );
}

function redirectToLogin(url: URL) {
  const redirectTo = url.pathname + url.search;
  const search = new URLSearchParams({
    redirectTo: authSearch({ redirectTo }).redirectTo ?? "/projects",
  });
  return new Response(null, {
    status: 302,
    headers: { Location: `/login?${search}` },
  });
}

// A share link's cookie opens one project to someone who isn't signed in.
function hasShareAccess(pathname: string, request: Request) {
  const projectId = /^\/project\/([^/]+)\/?$/.exec(pathname)?.[1];
  return Boolean(
    projectId && readShareCookie(request.headers.get("cookie"), projectId),
  );
}

const signedInSections: StartMiddleware = async (event, next) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || !isSignedInSection(url.pathname))
    return next();
  const session = hasSessionCookie(request.headers)
    ? await event.locals.web.auth.api.getSession({
        headers: request.headers,
        returnHeaders: true,
      })
    : null;
  const user = session?.response ?? null;
  if (!user && !hasShareAccess(url.pathname, request))
    return redirectToLogin(url);
  event.locals.session = Promise.resolve(user);
  const response = await next();
  for (const cookie of session?.headers.getSetCookie() ?? [])
    response.headers.append("Set-Cookie", cookie);
  return response;
};

export default [
  handleFailures,
  webRequest,
  oauthMetadata,
  createAPIHandler(routes),
  signedInSections,
];
