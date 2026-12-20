import { error, redirect } from "@sveltejs/kit";
import { eq } from "drizzle-orm";

import {
  projectCollaborator,
  projectShareLink,
} from "#lib/server/db/schema.ts";
import { sha256Hex } from "#lib/server/projects.ts";

import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({
  params,
  locals,
  cookies,
  setHeaders,
  url,
}) => {
  setHeaders({
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
  });
  const tokenHash = await sha256Hex(params.token);
  const [link] = await locals.db
    .select()
    .from(projectShareLink)
    .where(eq(projectShareLink.tokenHash, tokenHash))
    .limit(1);

  if (!link) throw error(404, "Share link is invalid or has been revoked.");

  if (locals.user) {
    await locals.db
      .insert(projectCollaborator)
      .values({
        projectId: link.projectId,
        userId: locals.user.id,
        role: link.role,
        shareLinkId: link.id,
      })
      .onConflictDoNothing();
  } else {
    cookies.set("texfolia_share", params.token, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: url.protocol === "https:",
      maxAge: 60 * 60 * 24 * 7,
    });
  }

  throw redirect(303, `/project/${link.projectId}`);
};
