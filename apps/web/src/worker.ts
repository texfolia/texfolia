import { handleRequest } from "virtual:solid-ssr-handler";

import { dispatchApiRoute } from "#/lib/api-router.server";
import type { readSession } from "#/lib/auth/session";
import { hasSessionCookie } from "#/lib/auth/session-cookie";
import { authSearch } from "#/lib/auth/sign-in-search";
import { serveOAuthMetadata } from "#/lib/mcp/metadata.server";
import { openShareLink } from "#/lib/sharing/open-share-http.server";
import { readShareCookie } from "#/lib/sharing/share-cookie.server";
import {
  withWebRequest,
  type WebRequestContext,
} from "#/lib/web-request.server";
import { createWebWorker } from "#/worker-runtime";

declare module "@solidjs/web" {
  interface RequestEventLocals {
    web: WebRequestContext;
    session?: ReturnType<typeof readSession>;
  }
}

export {
  AccountSettings,
  CompileUsage,
  ProjectAgents,
  ProjectBuilds,
  ProjectCollaboration,
} from "#/worker-runtime";

function redirectToLogin(redirectTo: string) {
  const search = new URLSearchParams({
    redirectTo: authSearch({ redirectTo }).redirectTo ?? "/projects",
  });
  return new Response(null, {
    status: 302,
    headers: { Location: `/login?${search}` },
  });
}

function appendHeaders(
  response: Response,
  cookies: readonly string[],
  sharePage: boolean,
) {
  if (!cookies.length && !sharePage) return response;
  const headers = new Headers(response.headers);
  for (const cookie of cookies) headers.append("Set-Cookie", cookie);
  if (sharePage) {
    headers.set("Cache-Control", "no-store");
    headers.set("Referrer-Policy", "no-referrer");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default createWebWorker((request, nonce) =>
  withWebRequest(async (context) => {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname.startsWith("/.well-known/"))
      return serveOAuthMetadata(request, context.auth);

    const apiResponse = await dispatchApiRoute(request, url.pathname, context);
    if (apiResponse) return apiResponse;

    let sharePage = false;
    const share =
      request.method === "GET"
        ? /^\/share\/([^/]+)\/?$/.exec(url.pathname)
        : null;
    if (share?.[1]) {
      const response = await openShareLink({
        request,
        token: share[1],
        context,
      });
      if (response) return response;
      sharePage = true;
    }

    let sessionPromise: ReturnType<typeof readSession> | undefined;
    const cookies: string[] = [];
    if (
      request.method === "GET" &&
      (url.pathname === "/projects" ||
        url.pathname === "/projects/" ||
        url.pathname.startsWith("/project/") ||
        url.pathname.startsWith("/settings/") ||
        url.pathname === "/settings")
    ) {
      const session = hasSessionCookie(request.headers)
        ? await context.auth.api.getSession({
            headers: request.headers,
            returnHeaders: true,
          })
        : null;
      if (session) cookies.push(...session.headers.getSetCookie());
      const resolved = session?.response ?? null;
      sessionPromise = Promise.resolve(resolved);
      if (!resolved) {
        const projectId = /^\/project\/([^/]+)\/?$/.exec(url.pathname)?.[1];
        if (
          !projectId ||
          !readShareCookie(request.headers.get("cookie"), projectId)
        )
          return redirectToLogin(url.pathname + url.search);
      }
    }

    const response = await handleRequest(request, {
      nonce,
      renderMode: "async",
      event: {
        locals: {
          web: context,
          ...(sessionPromise ? { session: sessionPromise } : {}),
        },
      },
    });
    return appendHeaders(response, cookies, sharePage);
  }),
);
