import { createFileRoute } from "@tanstack/react-router";

import { LinkNoLongerWorks } from "#/components/link-no-longer-works";
import { Page } from "#/components/page";
import { ProjectSharingLimit } from "#/lib/sharing/project-sharing-limit";
import { shareTokenPattern } from "#/lib/sharing/share-token";

// The link people receive. It only redeems the token and redirects to the
// project's one URL, `/project/$projectId`, so the token leaves the address bar
// and is never sent as a Referer. Links that no longer work fall through to the
// page below.
export const Route = createFileRoute("/share/$token")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    full: search.full === true,
  }),
  server: {
    handlers: {
      GET: async ({ request, params, context, next }) => {
        const url = new URL(request.url);
        if (
          !shareTokenPattern.test(params.token) ||
          url.searchParams.get("full") === "true"
        )
          return next();
        const [
          { env },
          { redeemShareLink },
          { shareCookie, clearShareCookie },
          { CollaboratorLimitError },
        ] = await Promise.all([
          import("cloudflare:workers"),
          import("#/lib/sharing/project-share-links.server"),
          import("#/lib/sharing/share-cookie.server"),
          import("#/lib/sharing/collaborator-limits.server"),
        ]);
        const session = await context.auth.api.getSession({
          headers: request.headers,
          query: { disableRefresh: true },
        });
        const redeemed = await redeemShareLink({
          db: context.db,
          token: params.token,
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
        if (!redeemed) return next();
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
            : shareCookie(projectId, params.token, { pending: signIn, secure }),
        );
        return new Response(null, { status: 303, headers });
      },
    },
  },
  head: () => ({
    meta: [
      { title: "Shared project | Texfolia" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
  component: SharedProjectUnavailable,
});

function SharedProjectUnavailable() {
  const { full } = Route.useSearch();
  return (
    <Page>
      {full ? (
        <ProjectSharingLimit retryHref="?full=false" />
      ) : (
        <LinkNoLongerWorks />
      )}
    </Page>
  );
}
