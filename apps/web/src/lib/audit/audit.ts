import type {
  AuditMetadata,
  AuditMetadataValue,
} from "@texfolia/db/schema/audit";

export type { AuditMetadata };

const organizationAuditActions = [
  "organization.updated",
  "invitation.created",
  "invitation.accepted",
  "invitation.rejected",
  "invitation.canceled",
  "invitation.expired",
  "member.added",
  "member.role_updated",
  "member.removed",
  "member.left",
  "team.created",
  "team.updated",
  "team.deleted",
  "team.member_added",
  "team.member_removed",
  "billing.subscription_started",
  "billing.subscription_updated",
  "billing.subscription_cancel_scheduled",
  "billing.subscription_canceled",
  "billing.seats_updated",
  "billing.payment_failed",
  "billing.ai_cap_updated",
  "billing.ai_member_updated",
  "billing.ai_models_updated",
  "billing.ai_chat_titles_updated",
  "project.share_link_created",
  "project.share_link_revoked",
  "project.organization_role_updated",
  "project.collaborator_granted",
  "project.collaborator_updated",
  "project.collaborator_revoked",
  "project.team_access_granted",
  "project.team_access_updated",
  "project.team_access_revoked",
] as const;

export type OrganizationAuditAction = (typeof organizationAuditActions)[number];

export const organizationAuditCategories = [
  "all",
  "invitations",
  "members",
  "teams",
  "billing",
  "sharing",
  "organization",
] as const;

export type OrganizationAuditCategory =
  (typeof organizationAuditCategories)[number];

export const organizationAuditCategoryLabels: Record<
  OrganizationAuditCategory,
  string
> = {
  all: "All events",
  invitations: "Invitations",
  members: "Members",
  teams: "Teams",
  billing: "Billing",
  sharing: "Project sharing",
  organization: "Organization",
};

export const organizationAuditCategoryPrefixes: Record<
  Exclude<OrganizationAuditCategory, "all">,
  string
> = {
  invitations: "invitation.",
  members: "member.",
  teams: "team.",
  billing: "billing.",
  sharing: "project.",
  organization: "organization.",
};

export type OrganizationAuditEventRecord = {
  id: string;
  organizationId: string;
  actorUserId: string | null;
  actor: { id: string; name: string; email: string } | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: AuditMetadata;
  createdAt: Date | string;
};

/**
 * Keys that must never be persisted in audit metadata (case-insensitive
 * substring match). Stripe resource IDs such as `stripeSubscriptionId` and
 * `stripeCustomerId` are explicitly allowed; secrets, tokens, passwords, and
 * raw share links are stripped.
 */
const forbiddenKeyPatterns = [
  "token",
  "secret",
  "password",
  "authorization",
  "cookie",
  "apikey",
  "api_key",
  "privatekey",
  "private_key",
  "signature",
  "credential",
  "backupcode",
  "backup_code",
  "otp",
];

/**
 * String values that look like secrets, bearer tokens, Stripe keys/webhook
 * secrets, or share URLs containing raw tokens.
 */
const forbiddenValuePatterns = [
  /^(?:sk|rk)_(?:live|test)_[A-Za-z0-9]+/,
  /^whsec_[A-Za-z0-9]+/,
  /^bearer\s+\S+/i,
  /\/share\/[A-Za-z0-9_-]{12,}/,
];

function isForbiddenKey(key: string) {
  const normalized = key.toLowerCase();
  return forbiddenKeyPatterns.some((pattern) => normalized.includes(pattern));
}

function isForbiddenValue(value: string) {
  return forbiddenValuePatterns.some((pattern) => pattern.test(value.trim()));
}

function sanitizeValue(
  value: unknown,
  depth: number,
): AuditMetadataValue | undefined {
  if (depth > 4) return undefined;
  if (value === null || typeof value === "boolean") return value;
  if (typeof value === "number")
    return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") {
    if (isForbiddenValue(value)) return undefined;
    return value.length > 500 ? `${value.slice(0, 500)}…` : value;
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) {
    const cleaned: AuditMetadataValue[] = [];
    for (const item of value.slice(0, 50)) {
      const next = sanitizeValue(item, depth + 1);
      if (next !== undefined) cleaned.push(next);
    }
    return cleaned;
  }
  if (typeof value === "object") {
    const out: AuditMetadata = {};
    for (const [key, entry] of Object.entries(value)) {
      if (isForbiddenKey(key)) continue;
      const cleaned = sanitizeValue(entry, depth + 1);
      if (cleaned !== undefined) out[key] = cleaned;
    }
    return out;
  }
  return undefined;
}

/**
 * Removes secrets, tokens, passwords, and raw share URLs from audit metadata
 * before persistence.
 */
export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | undefined,
): AuditMetadata {
  if (!metadata) return {};
  const result = sanitizeValue(metadata, 0);
  return result && typeof result === "object" && !Array.isArray(result)
    ? result
    : {};
}

function str(metadata: AuditMetadata, key: string): string | null {
  const value = metadata[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function num(metadata: AuditMetadata, key: string): number | null {
  const value = metadata[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function describeAuditEvent(
  event: Pick<
    OrganizationAuditEventRecord,
    "action" | "targetType" | "targetId" | "metadata"
  >,
): { summary: string; detail: string | null } {
  const m = event.metadata;
  const email = str(m, "email") ?? str(m, "targetEmail");
  const role = str(m, "role");
  const previousRole = str(m, "previousRole");
  const teamName = str(m, "teamName");
  const projectName = str(m, "projectName");
  const plan = str(m, "plan");
  const seats = num(m, "seats");
  const squeeze = (text: string) => text.replace(/\s+/g, " ");
  const out = (summary: string, detail: string | null = null) => ({
    summary,
    detail,
  });
  const roleDiff = previousRole && role ? `${previousRole} → ${role}` : null;
  const formerRole = previousRole ? `Former role: ${previousRole}` : null;
  const formerCurrentRole = role ? `Former role: ${role}` : null;
  const planDetail = plan ? `Plan: ${plan}` : null;

  switch (event.action) {
    case "organization.updated":
      return out(
        str(m, "name")
          ? `Renamed organization to ${str(m, "name")}`
          : "Updated organization settings",
      );
    case "invitation.created":
      return out(
        email
          ? `Invited ${email}${role ? ` as ${role}` : ""}`
          : "Sent an invitation",
      );
    case "invitation.accepted":
      return out(
        email
          ? `Accepted invitation for ${email}${role ? ` (${role})` : ""}`
          : "Accepted an invitation",
      );
    case "invitation.rejected":
      return out(
        email ? `Declined invitation for ${email}` : "Declined an invitation",
      );
    case "invitation.canceled":
      return out(
        email ? `Canceled invitation for ${email}` : "Canceled an invitation",
      );
    case "invitation.expired":
      return out(
        email ? `Invitation expired for ${email}` : "Invitation expired",
        role ? `Invited role: ${role}` : null,
      );
    case "member.added":
      return out(
        email ? `Added ${email}${role ? ` as ${role}` : ""}` : "Added a member",
      );
    case "member.role_updated":
      return out(
        email ? `Changed role for ${email}` : "Changed a member's role",
        roleDiff ?? (role ? `Role: ${role}` : null),
      );
    case "member.removed":
      return out(
        email ? `Removed ${email}` : "Removed a member",
        formerCurrentRole,
      );
    case "member.left":
      return out(
        email ? `${email} left the organization` : "Left the organization",
        formerCurrentRole,
      );
    case "team.created":
      return out(teamName ? `Created team ${teamName}` : "Created a team");
    case "team.updated":
      return out(teamName ? `Updated team ${teamName}` : "Updated a team");
    case "team.deleted":
      return out(teamName ? `Deleted team ${teamName}` : "Deleted a team");
    case "team.member_added":
      return out(
        email && teamName
          ? `Added ${email} to ${teamName}`
          : teamName
            ? `Added a member to ${teamName}`
            : "Added a member to a team",
      );
    case "team.member_removed":
      return out(
        email && teamName
          ? `Removed ${email} from ${teamName}`
          : teamName
            ? `Removed a member from ${teamName}`
            : "Removed a member from a team",
      );
    case "billing.subscription_started":
      return out(
        plan ? `Started ${plan} subscription` : "Started subscription",
        seats !== null ? `${seats} seat${seats === 1 ? "" : "s"}` : null,
      );
    case "billing.seats_updated":
      return out(
        seats !== null
          ? `Updated subscription seats to ${seats}`
          : "Updated subscription seats",
        planDetail,
      );
    case "billing.subscription_updated":
      return out(
        plan ? `Updated ${plan} subscription` : "Updated subscription",
        str(m, "status") ? `Status: ${str(m, "status")}` : null,
      );
    case "billing.subscription_cancel_scheduled":
      return out("Scheduled subscription cancellation", planDetail);
    case "billing.subscription_canceled":
      return out("Subscription ended", planDetail);
    case "billing.payment_failed": {
      const amountDue = num(m, "amountDue");
      const currency = str(m, "currency");
      return out(
        "Subscription payment failed",
        amountDue !== null && currency
          ? `${(amountDue / 100).toFixed(2)} ${currency.toUpperCase()}`
          : null,
      );
    }
    case "billing.ai_cap_updated": {
      const dollars = num(m, "monthlyCapDollars");
      return out(
        dollars !== null
          ? `Updated monthly AI spend cap to $${dollars.toFixed(2)}`
          : "Updated monthly AI spend cap",
      );
    }
    case "billing.ai_member_updated": {
      const changes: string[] = [];
      if (typeof m.assistantEnabled === "boolean")
        changes.push(m.assistantEnabled ? "assistant on" : "assistant off");
      if ("monthlyCapDollars" in m) {
        const cap = num(m, "monthlyCapDollars");
        changes.push(
          cap === null ? "no member cap" : `${cap.toFixed(2)} monthly cap`,
        );
      }
      return out(
        email
          ? `Updated AI controls for ${email}`
          : "Updated member AI controls",
        changes.length ? changes.join(", ") : null,
      );
    }
    case "billing.ai_models_updated": {
      const count = num(m, "modelCount");
      return out(
        count === null
          ? "Allowed all AI models"
          : `Limited AI to ${count} ${count === 1 ? "model" : "models"}`,
      );
    }
    case "billing.ai_chat_titles_updated":
      return out(
        m.privateChatTitlesVisible === true
          ? "Showed private AI chat titles to owners and admins"
          : "Hid private AI chat titles from owners and admins",
      );
    case "project.share_link_created":
      return out(
        projectName
          ? squeeze(`Created ${role ?? ""} share link on ${projectName}`)
          : "Created a project share link",
        m.emailedRecipient === true ? "Sent link by email" : null,
      );
    case "project.share_link_revoked":
      return out(
        projectName
          ? squeeze(`Revoked ${role ?? ""} share link on ${projectName}`)
          : "Revoked a project share link",
      );
    case "project.organization_role_updated":
      return out(
        projectName
          ? `Updated organization access on ${projectName}`
          : "Updated organization project access",
        `${previousRole ?? "none"} → ${role ?? "none"}`,
      );
    case "project.collaborator_granted":
      return out(
        email && projectName
          ? squeeze(`Granted ${email} ${role ?? ""} access to ${projectName}`)
          : "Granted collaborator access on a project",
      );
    case "project.collaborator_updated":
      return out(
        email && projectName
          ? `Updated ${email}'s access on ${projectName}`
          : "Updated collaborator access on a project",
        roleDiff,
      );
    case "project.collaborator_revoked":
      return out(
        projectName
          ? `Revoked collaborator access on ${projectName}`
          : "Revoked collaborator access on a project",
        formerRole,
      );
    case "project.team_access_granted":
      return out(
        teamName && projectName
          ? squeeze(
              `Granted team ${teamName} ${role ?? ""} access to ${projectName}`,
            )
          : "Granted team access on a project",
      );
    case "project.team_access_updated":
      return out(
        teamName && projectName
          ? `Updated team ${teamName}'s access on ${projectName}`
          : "Updated team access on a project",
        roleDiff,
      );
    case "project.team_access_revoked":
      return out(
        projectName
          ? `Revoked team access on ${projectName}`
          : "Revoked team access on a project",
        formerRole,
      );
    default:
      return out(
        event.action,
        event.targetId ? `${event.targetType}: ${event.targetId}` : null,
      );
  }
}
