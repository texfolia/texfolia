import type { WebRequestContext } from "~/server/web-request.server";

import { shareTokenPattern } from "../../lib/sharing/share-token";

export async function openShareLink({
  request,
  token,
  context,
}: {
  request: Request;
  token: string;
  context: WebRequestContext;
}) {
  const url = new URL(request.url);
  if (!shareTokenPattern.test(token) || url.searchParams.get("full") === "true")
    return undefined;
  const [
    { env },
    { redeemShareLink },
    { shareCookie, clearShareCookie },
    { CollaboratorLimitError },
  ] = await Promise.all([
    import("cloudflare:workers"),
    import("~/data/project-share-links.server"),
    import("~/server/sharing/share-cookie.server"),
    import("~/data/collaborator-limits.server"),
  ]);
  const session = await context.auth.api.getSession({
    headers: request.headers,
    query: { disableRefresh: true },
  });
  const redeemed = await redeemShareLink({
    db: context.db,
    token,
    userId: session?.user.id ?? null,
    live: { collaboration: env.COLLABORATION, builds: env.BUILDS },
  }).catch((error: unknown) => {
    if (error instanceof CollaboratorLimitError) return "full" as const;
    throw error;
  });
  if (redeemed === "full") {
    url.searchParams.set("full", "true");
    return new Response(null, {
      status: 303,
      headers: {
        Location: url.pathname + url.search,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  }
  if (!redeemed) return undefined;
  const { projectId, signIn } = redeemed;
  const secure = url.protocol === "https:";
  const project = `/project/${encodeURIComponent(projectId)}`;
  const headers = new Headers({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    Location: signIn
      ? `/login?${new URLSearchParams({ redirectTo: project })}`
      : project,
  });
  headers.append(
    "Set-Cookie",
    session
      ? clearShareCookie(projectId, secure)
      : shareCookie(projectId, token, { pending: signIn, secure }),
  );
  return new Response(null, { status: 303, headers });
}
