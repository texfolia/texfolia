import type { StartMiddleware } from "@solidjs/vite-plugin";
import { reportRequestFailure } from "@solidjs/web";
import { env, waitUntil } from "cloudflare:workers";
import { createAPIHandler } from "filesystem-routing/api";
import routes from "virtual:file-routes";

import { createDb } from "~/db";
import { fetchSession } from "~/lib/auth/session";
import { loginPath } from "~/lib/auth/sign-in-search";
import { serveOAuthMetadata } from "~/server/mcp/metadata.server";
import { readShareCookie } from "~/server/sharing/share-cookie.server";
import {
  createWebRequest,
  type WebRequestContext,
} from "~/server/web-request.server";

declare module "@solidjs/web" {
  interface RequestEventLocals {
    web: WebRequestContext;
    session?: ReturnType<typeof fetchSession>;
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

const webRequest: StartMiddleware = (event, next) => {
  event.locals.web = createWebRequest(
    () => createDb(env.HYPERDRIVE.connectionString, { max: 3 }),
    { collaboration: env.COLLABORATION, builds: env.BUILDS },
    waitUntil,
  );
  return next();
};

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
  const cookies: string[] = [];
  event.locals.session = fetchSession(event.locals.web, request, (cookie) =>
    cookies.push(cookie),
  );
  if (!(await event.locals.session) && !hasShareAccess(url.pathname, request))
    return new Response(null, {
      status: 302,
      headers: { Location: loginPath(url.pathname + url.search) },
    });
  const response = await next();
  for (const cookie of cookies) response.headers.append("Set-Cookie", cookie);
  return response;
};

export default [
  handleFailures,
  webRequest,
  oauthMetadata,
  createAPIHandler(routes),
  signedInSections,
];
