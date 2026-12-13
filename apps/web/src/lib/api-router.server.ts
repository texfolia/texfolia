import { handlers as assistantHandlers } from "#/lib/ai/assistant-http.server";
import { handlers as authHandlers } from "#/lib/auth/auth-http.server";
import { handlers as usageHandlers } from "#/lib/billing/usage-http.server";
import { handlers as usageRunsHandlers } from "#/lib/billing/usage-runs-http.server";
import { handlers as collaborationHandlers } from "#/lib/collaboration/socket-http.server";
import { handlers as pdfHandlers } from "#/lib/compile/pdf-http.server";
import { handlers as projectCompileHandlers } from "#/lib/compile/project-compile-http.server";
import { handlers as publicCompileHandlers } from "#/lib/compile/public-http.server";
import { handlers as synctexHandlers } from "#/lib/compile/synctex-http.server";
import { handlers as healthHandlers } from "#/lib/health-http.server";
import { handlers as mcpHandlers } from "#/lib/mcp/mcp-http.server";
import { handlers as metadataHandlers } from "#/lib/projects/metadata-http.server";
import { handlers as sourceHandlers } from "#/lib/projects/source-http.server";
import { handlers as accountExportHandlers } from "#/lib/settings/account-export-http.server";
import { handlers as accountSettingsHandlers } from "#/lib/settings/account-settings-http.server";
import type {
  WebHttpHandler,
  WebRequestContext,
} from "#/lib/web-request.server";

type AnyHandler = (input: {
  request: Request;
  context: WebRequestContext;
  params: Record<string, string>;
}) => Promise<Response> | Response;

type MethodMap = Partial<Record<string, AnyHandler>>;

type ApiRoute = {
  pattern: RegExp;
  params: readonly string[];
  handlers: MethodMap;
};

function route<P extends string = never>(
  pattern: RegExp,
  params: readonly P[],
  handlers: Partial<Record<string, WebHttpHandler<P>>>,
): ApiRoute {
  return {
    pattern,
    params,
    handlers,
  };
}

const apiRoutes: readonly ApiRoute[] = [
  route(/^\/mcp$/, [], mcpHandlers),
  route(/^\/api\/health$/, [], healthHandlers),
  route(/^\/api\/auth(?:\/.*)?$/, [], authHandlers),
  route(/^\/api\/account\/export$/, [], accountExportHandlers),
  route(/^\/api\/account\/settings$/, [], accountSettingsHandlers),
  route(/^\/api\/usage\/export$/, [], usageHandlers),
  route(/^\/api\/usage\/runs\/export$/, [], usageRunsHandlers),
  route(/^\/api\/v1\/compile$/, [], publicCompileHandlers),
  route(/^\/api\/ai\/([^/]+)$/, ["projectId"], assistantHandlers),
  route(
    /^\/api\/collaboration\/([^/]+)$/,
    ["projectId"],
    collaborationHandlers,
  ),
  route(/^\/api\/compile\/([^/]+)$/, ["projectId"], projectCompileHandlers),
  route(
    /^\/api\/projects\/([^/]+)\/metadata$/,
    ["projectId"],
    metadataHandlers,
  ),
  route(/^\/api\/pdf\/([^/]+)\/([^/]+)$/, ["projectId", "jobId"], pdfHandlers),
  route(
    /^\/api\/sources\/([^/]+)\/([^/]+)$/,
    ["projectId", "nodeId"],
    sourceHandlers,
  ),
  route(
    /^\/api\/synctex\/([^/]+)\/([^/]+)$/,
    ["projectId", "jobId"],
    synctexHandlers,
  ),
];

export async function dispatchApiRoute(
  request: Request,
  pathname: string,
  context: WebRequestContext,
): Promise<Response | undefined> {
  const normalized =
    pathname.length > 1 && pathname.endsWith("/")
      ? pathname.slice(0, -1)
      : pathname;
  for (const route of apiRoutes) {
    const match = route.pattern.exec(normalized);
    if (!match) continue;
    const handler =
      route.handlers[request.method] ??
      (request.method === "HEAD" ? route.handlers.GET : undefined);
    if (!handler) return new Response(null, { status: 405 });
    const params: Record<string, string> = {};
    for (let i = 0; i < route.params.length; i++) {
      const name = route.params[i];
      const raw = match[i + 1];
      if (!name || raw === undefined)
        return new Response(null, { status: 400 });
      try {
        params[name] = decodeURIComponent(raw);
      } catch {
        return new Response(null, { status: 400 });
      }
    }
    return handler({
      request,
      context,
      params,
    });
  }
  return undefined;
}
