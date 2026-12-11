import { defineRelations } from "drizzle-orm";

import * as authSchema from "../auth-schema";
import * as ai from "./ai";
import * as audit from "./audit";
import * as comments from "./comments";
import * as compileKeys from "./compile-keys";
import * as notifications from "./notifications";
import * as prepaid from "./prepaid";
import * as projects from "./projects";
import * as settings from "./settings";
import * as sharing from "./sharing";

export * from "../auth-schema";
export * from "./ai";
export * from "./audit";
export * from "./comments";
export * from "./compile-keys";
export * from "./notifications";
export * from "./prepaid";
export * from "./projects";
export * from "./settings";
export * from "./sharing";
export * from "./templates";

export const relations = defineRelations(
  {
    ...authSchema,
    ...ai,
    ...audit,
    ...comments,
    ...compileKeys,
    ...notifications,
    ...prepaid,
    ...projects,
    ...settings,
    ...sharing,
  },
  (r) => ({
    organizationAuditEvent: {
      organization: r.one.organization({
        from: r.organizationAuditEvent.organizationId,
        to: r.organization.id,
      }),
      actor: r.one.user({
        from: r.organizationAuditEvent.actorUserId,
        to: r.user.id,
      }),
    },
    project: {
      collaborators: r.many.projectCollaborator(),
      shareGrants: r.many.projectShareGrant(),
      teams: r.many.projectTeam(),
      jobs: r.many.projectJob(),
      nodes: r.many.projectNode(),
      owner: r.one.user({
        from: r.project.ownerId,
        to: r.user.id,
      }),
      // Members come from authRelations once the parts merge in createDb.
      organization: r.one.organization({
        from: r.project.organizationId,
        to: r.organization.id,
      }),
      // Every user's labels; filter by tag.userId when reading.
      tags: r.many.tag({
        from: r.project.id.through(r.projectTag.projectId),
        to: r.tag.id.through(r.projectTag.tagId),
      }),
    },
    projectCollaborator: {
      project: r.one.project({
        from: r.projectCollaborator.projectId,
        to: r.project.id,
      }),
      user: r.one.user({
        from: r.projectCollaborator.userId,
        to: r.user.id,
      }),
    },
    projectJob: {
      project: r.one.project({
        from: r.projectJob.projectId,
        to: r.project.id,
      }),
    },
    projectShareLink: {
      project: r.one.project({
        from: r.projectShareLink.projectId,
        to: r.project.id,
      }),
    },
    projectShareGrant: {
      link: r.one.projectShareLink({
        from: r.projectShareGrant.linkId,
        to: r.projectShareLink.id,
      }),
      project: r.one.project({
        from: r.projectShareGrant.projectId,
        to: r.project.id,
      }),
    },
    projectTeam: {
      project: r.one.project({
        from: r.projectTeam.projectId,
        to: r.project.id,
      }),
      team: r.one.team({
        from: r.projectTeam.teamId,
        to: r.team.id,
      }),
    },
    projectNode: {
      children: r.many.projectNode({
        from: r.projectNode.id,
        to: r.projectNode.parentId,
      }),
      parent: r.one.projectNode({
        from: r.projectNode.parentId,
        to: r.projectNode.id,
      }),
      project: r.one.project({
        from: r.projectNode.projectId,
        to: r.project.id,
      }),
    },
    user: {
      ownedProjects: r.many.project({
        from: r.user.id,
        to: r.project.ownerId,
      }),
      projectCollaborations: r.many.projectCollaborator({
        from: r.user.id,
        to: r.projectCollaborator.userId,
      }),
    },
  }),
);
