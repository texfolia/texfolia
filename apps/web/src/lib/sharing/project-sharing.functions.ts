import { createServerFn } from "@tanstack/react-start";
import { env } from "cloudflare:workers";

import { ensureSession } from "#/lib/auth/auth.functions";
import { createEmailDelivery } from "#/lib/email";

import {
  createShareLinkSchema,
  grantProjectAccessSchema,
  grantTeamAccessSchema,
  projectAccessSchema,
  revokeProjectAccessSchema,
  revokeShareLinkSchema,
  revokeTeamAccessSchema,
  setOrganizationRoleSchema,
  shareLinksSchema,
  transferProjectSchema,
} from "./project-sharing.schema";

const live = () => ({ collaboration: env.COLLABORATION, builds: env.BUILDS });
const email = () =>
  createEmailDelivery(env.BACKGROUND, process.env.BETTER_AUTH_URL);

export const getProjectAccess = createServerFn({ method: "GET" })
  .validator(projectAccessSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const server = await import("./project-sharing.server");
    return server.getProjectAccess({
      db: context.db,
      userId: session.user.id,
      projectId: data.projectId,
    });
  });

export const grantProjectAccess = createServerFn({ method: "POST" })
  .validator(grantProjectAccessSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const server = await import("./project-sharing.server");
    return server.grantProjectAccess({
      db: context.db,
      userId: session.user.id,
      data,
      live: live(),
      email: email(),
    });
  });

export const revokeProjectAccess = createServerFn({ method: "POST" })
  .validator(revokeProjectAccessSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const server = await import("./project-sharing.server");
    return server.revokeProjectAccess({
      db: context.db,
      userId: session.user.id,
      data,
      live: live(),
    });
  });

export const transferProject = createServerFn({ method: "POST" })
  .validator(transferProjectSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const server = await import("./project-transfer.server");
    return server.transferProject({
      db: context.db,
      userId: session.user.id,
      data,
      live: live(),
    });
  });

export const setOrganizationRole = createServerFn({ method: "POST" })
  .validator(setOrganizationRoleSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const server = await import("./project-sharing.server");
    return server.setOrganizationRole({
      db: context.db,
      userId: session.user.id,
      data,
      live: live(),
    });
  });

export const grantTeamAccess = createServerFn({ method: "POST" })
  .validator(grantTeamAccessSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const server = await import("./project-sharing.server");
    return server.grantTeamAccess({
      db: context.db,
      userId: session.user.id,
      data,
      live: live(),
    });
  });

export const revokeTeamAccess = createServerFn({ method: "POST" })
  .validator(revokeTeamAccessSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const server = await import("./project-sharing.server");
    return server.revokeTeamAccess({
      db: context.db,
      userId: session.user.id,
      data,
      live: live(),
    });
  });

export const listShareLinks = createServerFn({ method: "GET" })
  .validator(shareLinksSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const server = await import("./project-share-links.server");
    return server.listShareLinks({
      db: context.db,
      userId: session.user.id,
      projectId: data.projectId,
    });
  });

export const createShareLink = createServerFn({ method: "POST" })
  .validator(createShareLinkSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const server = await import("./project-share-links.server");
    return server.createShareLink({
      db: context.db,
      userId: session.user.id,
      data,
      email: email(),
    });
  });

export const revokeShareLink = createServerFn({ method: "POST" })
  .validator(revokeShareLinkSchema)
  .handler(async ({ data, context }) => {
    const session = await ensureSession();
    const server = await import("./project-share-links.server");
    return server.revokeShareLink({
      db: context.db,
      userId: session.user.id,
      data,
      live: live(),
    });
  });
