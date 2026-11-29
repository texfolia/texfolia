import { z } from "zod";

import { projectRoles } from "#/lib/projects/roles";

import { shareTokenPattern } from "./share-token";

export const projectRoleSchema = z.enum(projectRoles);
export const shareTokenSchema = z.string().regex(shareTokenPattern);
export const shareLinkLimit = 10;

export const projectAccessSchema = z.object({ projectId: z.uuid() });
export const grantProjectAccessSchema = projectAccessSchema.extend({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  role: projectRoleSchema,
});
export const revokeProjectAccessSchema = projectAccessSchema.extend({
  userId: z.string().min(1),
});
export const transferProjectSchema = projectAccessSchema.extend({
  userId: z.string().min(1),
});
export const setOrganizationRoleSchema = projectAccessSchema.extend({
  role: projectRoleSchema.nullable(),
});
export const grantTeamAccessSchema = projectAccessSchema.extend({
  teamId: z.string().min(1),
  role: projectRoleSchema,
});
export const revokeTeamAccessSchema = projectAccessSchema.extend({
  teamId: z.string().min(1),
});

export const shareLinksSchema = projectAccessSchema;
export const createShareLinkSchema = projectAccessSchema.extend({
  role: projectRoleSchema,
  recipientEmail: z.string().trim().toLowerCase().pipe(z.email()).optional(),
});
export const revokeShareLinkSchema = projectAccessSchema.extend({
  linkId: z.uuid(),
});
