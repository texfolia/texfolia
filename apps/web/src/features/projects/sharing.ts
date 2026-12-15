import { query } from "@solidjs/router";
import { env } from "cloudflare:workers";
import * as v from "valibot";

import {
  createShareLink,
  listShareLinks,
  revokeShareLink,
} from "~/features/sharing/project-share-links.server";
import {
  createShareLinkSchema,
  grantProjectAccessSchema,
  grantTeamAccessSchema,
  projectAccessSchema,
  revokeProjectAccessSchema,
  revokeShareLinkSchema,
  revokeTeamAccessSchema,
  setOrganizationRoleSchema,
  transferProjectSchema,
} from "~/features/sharing/project-sharing.schema";
import {
  getProjectAccess,
  grantProjectAccess,
  grantTeamAccess,
  revokeProjectAccess,
  revokeTeamAccess,
  setOrganizationRole,
} from "~/features/sharing/project-sharing.server";
import { transferProject } from "~/features/sharing/project-transfer.server";
import { sharePath } from "~/features/sharing/share-token";
import { loginRedirect, readSession, requestEvent } from "~/lib/auth/session";
import { createEmailDelivery } from "~/lib/email/delivery";

async function shareContext(projectId: string) {
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect(`/project/${projectId}`);
  return { db: event.locals.web.db, userId: session.user.id };
}

export async function readLinks(projectId: string) {
  "use server";
  const data = v.parse(projectAccessSchema, { projectId });
  const context = await shareContext(data.projectId);
  const { canManage, links } = await listShareLinks({ ...context, ...data });
  return { canManage, links: links.map(({ id, role }) => ({ id, role })) };
}

export async function addShareLink(input: {
  projectId: string;
  role: "viewer" | "editor";
  recipientEmail?: string;
}) {
  "use server";
  const data = v.parse(createShareLinkSchema, input);
  const context = await shareContext(data.projectId);
  const link = await createShareLink({
    ...context,
    data,
    email: createEmailDelivery(
      env.BACKGROUND,
      process.env.BETTER_AUTH_URL,
      env.SHARING_EMAILS,
    ),
  });
  return { id: link.id, path: sharePath(link.token) };
}

export async function removeShareLink(projectId: string, linkId: string) {
  "use server";
  const data = v.parse(revokeShareLinkSchema, { projectId, linkId });
  const context = await shareContext(data.projectId);
  await revokeShareLink({
    ...context,
    data,
    live: { collaboration: env.COLLABORATION, builds: env.BUILDS },
  });
}

export const loadLinks = query(readLinks, "project-share-links");

export async function readProjectAccess(projectId: string) {
  "use server";
  const data = v.parse(projectAccessSchema, { projectId });
  const context = await shareContext(data.projectId);
  return getProjectAccess({ ...context, ...data });
}

export const loadProjectAccess = query(readProjectAccess, "project-access");

const accessActionSchema = v.variant("kind", [
  v.object({ kind: v.literal("grant"), ...grantProjectAccessSchema.entries }),
  v.object({ kind: v.literal("revoke"), ...revokeProjectAccessSchema.entries }),
  v.object({
    kind: v.literal("organization"),
    ...setOrganizationRoleSchema.entries,
  }),
  v.object({ kind: v.literal("grant-team"), ...grantTeamAccessSchema.entries }),
  v.object({
    kind: v.literal("revoke-team"),
    ...revokeTeamAccessSchema.entries,
  }),
  v.object({ kind: v.literal("transfer"), ...transferProjectSchema.entries }),
]);

export type AccessAction = v.InferInput<typeof accessActionSchema>;

export async function changeAccess(input: AccessAction) {
  "use server";
  const data = v.parse(accessActionSchema, input);
  const context = await shareContext(data.projectId);
  const live = { collaboration: env.COLLABORATION, builds: env.BUILDS };
  const options = { ...context, live };
  switch (data.kind) {
    case "grant":
      await grantProjectAccess({
        ...options,
        data,
        email: createEmailDelivery(
          env.BACKGROUND,
          process.env.BETTER_AUTH_URL,
          env.SHARING_EMAILS,
        ),
      });
      break;
    case "revoke":
      await revokeProjectAccess({ ...options, data });
      break;
    case "organization":
      await setOrganizationRole({ ...options, data });
      break;
    case "grant-team":
      await grantTeamAccess({ ...options, data });
      break;
    case "revoke-team":
      await revokeTeamAccess({ ...options, data });
      break;
    case "transfer":
      await transferProject({ ...options, data });
  }
}
