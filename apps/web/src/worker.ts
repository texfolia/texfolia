import { getSessionCookie } from "better-auth/cookies";
import {
  createAPIMatcher,
  type FileRouteHandlers,
} from "filesystem-routing/api";
import routes from "virtual:file-routes";
import { handleRequest } from "virtual:solid-ssr-handler";

import { serveOAuthMetadata } from "~/features/mcp/metadata.server";
import { openShareLink } from "~/features/sharing/open-share-http.server";
import { readShareCookie } from "~/features/sharing/share-cookie.server";
import type { readSession } from "~/lib/auth/session";
import { authSearch } from "~/lib/auth/sign-in-search";
import {
  withWebRequest,
  type WebRequestContext,
} from "~/lib/web-request.server";
import { createWebWorker } from "~/worker-runtime";

declare module "@solidjs/web" {
  interface RequestEventLocals {
    web: WebRequestContext;
    session?: ReturnType<typeof readSession>;
  }
}

export {
  CompileUsage,
  ProjectAgents,
  ProjectBuilds,
  ProjectCollaboration,
} from "~/worker-runtime";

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

const matchApiRoute = createAPIMatcher(routes as readonly FileRouteHandlers[]);
const apiMethods = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "OPTIONS",
] as const;

async function dispatchApiRoute(
  request: Request,
  pathname: string,
  context: WebRequestContext,
): Promise<Response | undefined> {
  const normalized =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  const matched = matchApiRoute(normalized, request.method);
  if (!matched) {
    for (const method of apiMethods) {
      if (method !== request.method && matchApiRoute(normalized, method)) {
        return new Response(null, { status: 405 });
      }
    }
    return undefined;
  }
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(matched.params ?? {})) {
    try {
      params[key] = decodeURIComponent(value);
    } catch {
      return new Response(null, { status: 400 });
    }
  }
  const mod =
    "import" in matched.handler
      ? await matched.handler.import()
      : matched.handler.require();
  const handler =
    mod[request.method] ?? (request.method === "HEAD" ? mod.GET : undefined);
  if (!handler) return new Response(null, { status: 405 });
  return (await handler({ request, context, params })) as Response;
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
      const session = getSessionCookie(request.headers)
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
