import type { Db } from "@texfolia/db";
import {
  project,
  projectCollaborator,
  projectShareGrant,
  projectShareLink,
  user,
} from "@texfolia/db/schema";
import { CONFIG_FILENAME } from "@texfolia/latex";
import { parseConfig } from "@texfolia/lint";
import { and, asc, count, eq, isNull, sql } from "drizzle-orm";
import * as v from "valibot";

import { recordOrganizationAuditEvent } from "#/lib/audit/audit.server";
import { projectPlan } from "#/lib/billing/entitlements";
import type {
  EmailDelivery,
  EmailNotificationStatus,
} from "#/lib/email/delivery";
import { projectShareLinkEmail } from "#/lib/email/messages";
import {
  lockManagedProject as lockManaged,
  readProjectAccess,
  type ProjectTransaction,
  sharePrincipal,
} from "#/lib/projects/access";
import {
  invalidateProjectAccess,
  type LiveProjects,
} from "#/lib/projects/live";
import { projectPaths } from "#/lib/projects/paths";
import type { ProjectRole } from "#/lib/projects/roles";
import { encodeSource } from "#/lib/storage";
import type { SourceBucket } from "#/lib/storage/server";

import { checkCollaboratorLimit } from "./collaborator-limits.server";
import {
  type createShareLinkSchema,
  type revokeShareLinkSchema,
  shareLinkLimit,
  shareTokenSchema,
} from "./project-sharing.schema";
import { sharePath } from "./share-token";
import { takeSharingEmail } from "./sharing-limit.server";

async function hashShareToken(token: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return encodeSource(new Uint8Array(digest));
}

function createToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return encodeSource(bytes)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/[=]+$/, "");
}

function lockManagedProject(
  tx: ProjectTransaction,
  projectId: string,
  userId: string,
) {
  return lockManaged(
    tx,
    projectId,
    userId,
    "Only people who manage this project can manage links.",
  );
}

function listLinks(tx: ProjectTransaction | Db, projectId: string) {
  return tx
    .select({
      id: projectShareLink.id,
      role: projectShareLink.role,
      createdAt: projectShareLink.createdAt,
    })
    .from(projectShareLink)
    .where(eq(projectShareLink.projectId, projectId))
    .orderBy(asc(projectShareLink.createdAt));
}

export async function listShareLinks({
  db,
  userId,
  projectId,
}: {
  db: Db;
  userId: string;
  projectId: string;
}) {
  const { manager } = await readProjectAccess({
    tx: db,
    projectId,
    userId,
    access: "read",
  });
  if (!manager) return { canManage: false, links: [] };
  return { canManage: true, links: await listLinks(db, projectId) };
}

export async function createShareLink({
  db,
  userId,
  data,
  email,
}: {
  db: Db;
  userId: string;
  data: v.InferOutput<typeof createShareLinkSchema>;
  email?: EmailDelivery;
}) {
  const recipientEmail = data.recipientEmail?.trim().toLowerCase();
  const created = await db.transaction(async (tx) => {
    const found = await lockManagedProject(tx, data.projectId, userId);
    const [existing] = await tx
      .select({ count: count() })
      .from(projectShareLink)
      .where(eq(projectShareLink.projectId, data.projectId));
    if ((existing?.count ?? 0) >= shareLinkLimit)
      throw new Error(
        `A project can have at most ${shareLinkLimit} share links. Revoke one first.`,
      );
    let senderName = "Someone";
    if (recipientEmail) {
      const [sender] = await tx
        .select({ name: user.name, email: user.email })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1);
      if (sender && sender.email.toLowerCase() === recipientEmail)
        throw new Error("You already have access to this project.");
      const [existingCollaborator] = await tx
        .select({ userId: projectCollaborator.userId })
        .from(projectCollaborator)
        .innerJoin(user, eq(projectCollaborator.userId, user.id))
        .where(
          and(
            eq(projectCollaborator.projectId, data.projectId),
            sql`lower(${user.email}) = ${recipientEmail}`,
          ),
        )
        .limit(1);
      if (existingCollaborator)
        throw new Error("That person already has access to this project.");
      await takeSharingEmail(tx, userId);
      senderName = sender?.name ?? senderName;
    }
    const token = createToken();
    const [link] = await tx
      .insert(projectShareLink)
      .values({
        projectId: data.projectId,
        tokenHash: await hashShareToken(token),
        role: data.role,
        createdBy: userId,
      })
      .returning({
        id: projectShareLink.id,
        role: projectShareLink.role,
        createdAt: projectShareLink.createdAt,
      });
    if (!link) throw new Error("Share link could not be created.");
    if (found.organizationId) {
      await recordOrganizationAuditEvent(tx, {
        organizationId: found.organizationId,
        actorUserId: userId,
        action: "project.share_link_created",
        targetType: "share_link",
        targetId: link.id,
        metadata: {
          projectId: data.projectId,
          projectName: found.name,
          role: link.role,
          emailedRecipient: Boolean(recipientEmail),
        },
      });
    }
    // The token is returned only here; the database keeps its hash.
    return { link, token, projectName: found.name, senderName };
  });
  let notification: EmailNotificationStatus = "none";
  if (recipientEmail && email) {
    const url = new URL(sharePath(created.token), email.baseURL);
    try {
      await email.send(
        projectShareLinkEmail({
          to: recipientEmail,
          projectName: created.projectName,
          senderName: created.senderName,
          role: created.link.role,
          url,
        }),
      );
      notification = "queued";
    } catch (error) {
      console.error("Failed to queue project share-link email", error);
      notification = "failed";
    }
  }
  return { ...created.link, token: created.token, notification };
}

export async function revokeShareLink({
  db,
  userId,
  data,
  live,
}: {
  db: Db;
  userId: string;
  data: v.InferOutput<typeof revokeShareLinkSchema>;
  live?: LiveProjects;
}) {
  const userIds = await db.transaction(async (tx) => {
    const found = await lockManagedProject(tx, data.projectId, userId);
    // Accounts that redeemed the link lose its grant with it.
    const redeemed = await tx
      .select({ userId: projectShareGrant.userId })
      .from(projectShareGrant)
      .where(eq(projectShareGrant.linkId, data.linkId));
    const [deleted] = await tx
      .delete(projectShareLink)
      .where(
        and(
          eq(projectShareLink.projectId, data.projectId),
          eq(projectShareLink.id, data.linkId),
        ),
      )
      .returning({ id: projectShareLink.id, role: projectShareLink.role });
    if (found.organizationId && deleted) {
      await recordOrganizationAuditEvent(tx, {
        organizationId: found.organizationId,
        actorUserId: userId,
        action: "project.share_link_revoked",
        targetType: "share_link",
        targetId: deleted.id,
        metadata: {
          projectId: data.projectId,
          projectName: found.name,
          role: deleted.role,
          revokedGrants: redeemed.length,
        },
      });
    }
    return [
      sharePrincipal(data.linkId),
      ...redeemed.map((grant) => grant.userId),
    ];
  });
  await invalidateProjectAccess(live, data.projectId, userIds);
}

export async function resolveShareToken(db: Db, token: string) {
  if (!v.safeParse(shareTokenSchema, token).success) return null;
  const [link] = await db
    .select({
      id: projectShareLink.id,
      projectId: projectShareLink.projectId,
      role: projectShareLink.role,
    })
    .from(projectShareLink)
    .where(eq(projectShareLink.tokenHash, await hashShareToken(token)));
  return link ?? null;
}

export type RedeemedShareLink = {
  projectId: string;
  role: ProjectRole;
  // Comment and edit links need an account; the caller asks them to sign in.
  signIn: boolean;
};

/**
 * Validates a share token for a live project. A signed-in account gets a grant
 * tied to the link, so revoking the link revokes the grant. Without an account
 * nothing is stored: a view link's guest presents the token again, from the
 * share cookie, on every request.
 */
export async function redeemShareLink({
  db,
  token,
  userId,
  live,
}: {
  db: Db;
  token: string;
  userId: string | null;
  live?: LiveProjects;
}): Promise<RedeemedShareLink | null> {
  if (!v.safeParse(shareTokenSchema, token).success) return null;
  const tokenHash = await hashShareToken(token);
  const outcome = await db.transaction(async (tx) => {
    // Serialize new grants with other changes to project access.
    const [link] = await tx
      .select({
        id: projectShareLink.id,
        projectId: projectShareLink.projectId,
        role: projectShareLink.role,
        ownerId: project.ownerId,
        organizationId: project.organizationId,
      })
      .from(projectShareLink)
      .innerJoin(
        project,
        and(
          eq(project.id, projectShareLink.projectId),
          isNull(project.deletedAt),
        ),
      )
      .where(eq(projectShareLink.tokenHash, tokenHash))
      .for(userId === null ? "share" : "update", { of: project });
    if (!link) return null;
    if (userId === null)
      return {
        result: {
          projectId: link.projectId,
          role: link.role,
          signIn: link.role !== "viewer",
        },
        invalidate: false,
      };
    // Read the link again after acquiring the project lock, since a revocation
    // could have committed while the first query was waiting.
    const [current] = await tx
      .select({ id: projectShareLink.id })
      .from(projectShareLink)
      .where(eq(projectShareLink.id, link.id));
    if (!current) return null;
    await checkCollaboratorLimit(tx, {
      projectId: link.projectId,
      plan: await projectPlan(tx, link),
      ownerId: link.ownerId,
      userId,
    });
    const [granted] = await tx
      .insert(projectShareGrant)
      .values({ linkId: link.id, projectId: link.projectId, userId })
      .onConflictDoNothing()
      .returning({ linkId: projectShareGrant.linkId });
    return {
      result: { projectId: link.projectId, role: link.role, signIn: false },
      invalidate: Boolean(granted),
    };
  });
  if (!outcome) return null;
  // A socket opened before may have cached less access.
  if (outcome.invalidate && userId !== null)
    await invalidateProjectAccess(live, outcome.result.projectId, [userId]);
  return outcome.result;
}

// What an anonymous guest's view-only page shows: the file list and main file.
// Sources and the PDF load from the API with the share cookie.
export async function getSharedProject({
  db,
  token,
  projectId,
  bucket,
}: {
  db: Db;
  token: string;
  projectId: string;
  /** Where texfolia.toml, which names the main document, is saved. */
  bucket?: SourceBucket;
}) {
  if (!v.safeParse(shareTokenSchema, token).success) return null;
  const tokenHash = await hashShareToken(token);
  // Read-only, so no transaction or locks. The nodes are read alongside and
  // used only once the link checks out.
  const [[found], nodes] = await Promise.all([
    db
      .select({
        id: project.id,
        name: project.name,
        mainFile: project.mainFile,
        configKey: project.engineConfigKey,
      })
      .from(projectShareLink)
      .innerJoin(
        project,
        and(
          eq(project.id, projectShareLink.projectId),
          isNull(project.deletedAt),
        ),
      )
      .where(
        and(
          eq(projectShareLink.tokenHash, tokenHash),
          eq(projectShareLink.projectId, projectId),
          eq(projectShareLink.role, "viewer"),
        ),
      ),
    db.query.projectNode.findMany({
      columns: {
        id: true,
        parentId: true,
        name: true,
        kind: true,
        objectKey: true,
      },
      where: { projectId, deletedAt: { isNull: true } },
    }),
  ]);
  if (!found) return null;
  const paths = projectPaths(nodes);
  const configKey = nodes.find(
    (node) => node.kind === "text" && paths.get(node.id) === CONFIG_FILENAME,
  )?.objectKey;
  // The project row caches the main file for this version of the config.
  const cached = !!configKey && found.configKey === configKey;
  const configObject =
    configKey && bucket && !cached ? await bucket.get(configKey) : null;
  const config = configObject
    ? parseConfig(await configObject.text()).config
    : undefined;
  return {
    projectId: found.id,
    name: found.name,
    mainFile: cached ? found.mainFile : (config?.compile?.main ?? null),
    nodes: nodes.map(({ id, parentId, name, kind }) => ({
      id,
      parentId,
      name,
      kind,
    })),
  };
}
