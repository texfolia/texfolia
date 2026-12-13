import * as v from "valibot";

import { projectRoles } from "#/features/projects/roles";

import { shareTokenPattern } from "./share-token";

export const projectRoleSchema = v.picklist(projectRoles);
export const shareTokenSchema = v.pipe(v.string(), v.regex(shareTokenPattern));
export const shareLinkLimit = 10;

export const projectAccessSchema = v.object({
  projectId: v.pipe(v.string(), v.uuid()),
});
export const grantProjectAccessSchema = v.object({
  ...projectAccessSchema.entries,
  email: v.pipe(v.string(), v.trim(), v.toLowerCase(), v.email()),
  role: projectRoleSchema,
});
export const revokeProjectAccessSchema = v.object({
  ...projectAccessSchema.entries,
  userId: v.pipe(v.string(), v.minLength(1)),
});
export const transferProjectSchema = v.object({
  ...projectAccessSchema.entries,
  userId: v.pipe(v.string(), v.minLength(1)),
});
export const setOrganizationRoleSchema = v.object({
  ...projectAccessSchema.entries,
  role: v.nullable(projectRoleSchema),
});
export const grantTeamAccessSchema = v.object({
  ...projectAccessSchema.entries,
  teamId: v.pipe(v.string(), v.minLength(1)),
  role: projectRoleSchema,
});
export const revokeTeamAccessSchema = v.object({
  ...projectAccessSchema.entries,
  teamId: v.pipe(v.string(), v.minLength(1)),
});

export const createShareLinkSchema = v.object({
  ...projectAccessSchema.entries,
  role: projectRoleSchema,
  recipientEmail: v.optional(
    v.pipe(v.string(), v.trim(), v.toLowerCase(), v.email()),
  ),
});
export const revokeShareLinkSchema = v.object({
  ...projectAccessSchema.entries,
  linkId: v.pipe(v.string(), v.uuid()),
});
