import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import {
  getRequestUrl,
  setCookie,
  setResponseHeader,
} from "@tanstack/react-start/server";
import { eq } from "drizzle-orm";
import { Link2Off } from "lucide-react";
import * as v from "valibot";

import { Button } from "#lib/components/ui/button.tsx";
import * as Empty from "#lib/components/ui/empty.tsx";
import {
  projectCollaborator,
  projectShareLink,
} from "#lib/server/db/schema.ts";
import { sha256Hex, SHARE_COOKIE } from "#lib/server/projects/access.ts";

/** Gives the person access to a link's project, or does nothing for a dead link. */
const openShareLink = createServerFn({ method: "POST" })
  .validator(v.string())
  .handler(async ({ data: token, context: { db, user } }) => {
    setResponseHeader("Cache-Control", "no-store");
    setResponseHeader("Referrer-Policy", "no-referrer");
    const [link] = await db
      .select()
      .from(projectShareLink)
      .where(eq(projectShareLink.tokenHash, await sha256Hex(token)))
      .limit(1);
    if (!link) return;

    if (user)
      await db
        .insert(projectCollaborator)
        .values({
          projectId: link.projectId,
          userId: user.id,
          role: link.role,
          shareLinkId: link.id,
        })
        .onConflictDoNothing();
    else
      setCookie(SHARE_COOKIE, token, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: getRequestUrl().protocol === "https:",
        maxAge: 60 * 60 * 24 * 7,
      });

    throw redirect({
      to: "/project/$projectId",
      params: { projectId: link.projectId },
      statusCode: 303,
    });
  });

export const Route = createFileRoute("/share/$token")({
  loader: ({ params }) => openShareLink({ data: params.token }),
  head: () => ({ meta: [{ title: "Link unavailable | Texfolia" }] }),
  component: DeadLinkPage,
});

function DeadLinkPage() {
  return (
    <main className="bg-background text-foreground flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-md">
        <Empty.Root>
          <Empty.Media>
            <Link2Off aria-hidden="true" />
          </Empty.Media>
          <Empty.Header>
            <Empty.Title>This link no longer works</Empty.Title>
            <Empty.Description>
              This share link is invalid or has been revoked by the project
              owner.
            </Empty.Description>
          </Empty.Header>
          <Empty.Content>
            <Button size="sm" render={<Link to="/" />}>
              Go home
            </Button>
          </Empty.Content>
        </Empty.Root>
      </div>
    </main>
  );
}
