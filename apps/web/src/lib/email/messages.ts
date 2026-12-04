import type { EmailMessage } from "./delivery";

export type ProjectEmailRole = "viewer" | "commenter" | "editor";

const roleAccess: Record<ProjectEmailRole, string> = {
  viewer: "view",
  commenter: "comment on",
  editor: "edit",
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function cleanSubjectText(value: string) {
  return value.replaceAll(/[\r\n]+/g, " ").trim();
}

export function verifyEmailEmail({
  to,
  url,
}: {
  to: string;
  url: string;
}): EmailMessage {
  return {
    to,
    subject: "Verify your Texfolia email",
    text: `Verify your email address to finish signing in to Texfolia: ${url}. The link expires in 1 hour. If you did not create an account, ignore this email.`,
    html: `<p>Verify your email address to finish signing in to Texfolia:</p><p><a href="${escapeHtml(url)}">Verify email</a></p><p>The link expires in 1 hour. If you did not create an account, ignore this email.</p>`,
  };
}

export function signInCodeEmail({
  to,
  code,
}: {
  to: string;
  code: string;
}): EmailMessage {
  const safeCode = escapeHtml(code);
  return {
    to,
    subject: "Your Texfolia sign-in code",
    text: `Your Texfolia sign-in code is ${code}. It expires in 5 minutes. If you did not try to sign in, ignore this email.`,
    html: `<p>Your Texfolia sign-in code is <strong>${safeCode}</strong>.</p><p>It expires in 5 minutes. If you did not try to sign in, ignore this email.</p>`,
  };
}

export function changeEmailConfirmationEmail({
  to,
  newEmail,
  url,
}: {
  to: string;
  newEmail: string;
  url: string;
}): EmailMessage {
  const safeNewEmail = escapeHtml(newEmail);
  return {
    to,
    subject: "Confirm your new Texfolia email",
    text: `Confirm changing your Texfolia sign-in email to ${newEmail}: ${url}. If you did not request this, ignore this email.`,
    html: `<p>Confirm changing your Texfolia sign-in email to <strong>${safeNewEmail}</strong>:</p><p><a href="${escapeHtml(url)}">Confirm email change</a></p><p>If you did not request this, ignore this email.</p>`,
  };
}

export function invitationEmail({
  to,
  organization,
  url,
}: {
  to: string;
  organization: string;
  url: URL;
}): EmailMessage {
  const organizationName = cleanSubjectText(organization);
  const safeOrganization = escapeHtml(organizationName);
  const safeUrl = escapeHtml(url.href);
  return {
    to,
    subject: `You're invited to join ${organizationName} on Texfolia`,
    text: `You've been invited to join ${organizationName} on Texfolia. Sign in with this email address to review the invitation: ${url.href}`,
    html: `<p>You've been invited to join <strong>${safeOrganization}</strong> on Texfolia.</p><p>Sign in with this email address to <a href="${safeUrl}">review the invitation</a>.</p>`,
  };
}

export function projectCollaboratorEmail({
  to,
  projectName,
  inviterName,
  role,
  url,
}: {
  to: string;
  projectName: string;
  inviterName: string;
  role: ProjectEmailRole;
  url: URL;
}): EmailMessage {
  const access = roleAccess[role];
  const safeProjectSubject = cleanSubjectText(projectName);
  const safeInviter = escapeHtml(inviterName);
  const safeProject = escapeHtml(projectName);
  const safeUrl = escapeHtml(url.href);
  return {
    to,
    subject: `You were added to ${safeProjectSubject} on Texfolia`,
    text: `${inviterName} shared "${projectName}" with you on Texfolia so you can ${access} it. Sign in with this email address to open the project: ${url.href}`,
    html: `<p>${safeInviter} shared <strong>${safeProject}</strong> with you on Texfolia so you can ${access} it.</p><p>Sign in with this email address to <a href="${safeUrl}">open the project</a>.</p>`,
  };
}

export function projectShareLinkEmail({
  to,
  projectName,
  senderName,
  role,
  url,
}: {
  to: string;
  projectName: string;
  senderName: string;
  role: ProjectEmailRole;
  url: URL;
}): EmailMessage {
  const access = roleAccess[role];
  // Anyone can open a view link; comment and edit links need an account.
  const signIn =
    role === "viewer"
      ? "without signing in"
      : "after signing in or creating an account";
  const safeSenderSubject = cleanSubjectText(senderName);
  const safeProjectSubject = cleanSubjectText(projectName);
  const safeSender = escapeHtml(senderName);
  const safeProject = escapeHtml(projectName);
  const safeUrl = escapeHtml(url.href);
  return {
    to,
    subject: `${safeSenderSubject} shared ${safeProjectSubject} on Texfolia`,
    text: `${senderName} shared a link to "${projectName}" on Texfolia so you can ${access} it ${signIn}: ${url.href}`,
    html: `<p>${safeSender} shared a link to <strong>${safeProject}</strong> on Texfolia so you can ${access} it ${signIn}.</p><p><a href="${safeUrl}">Open shared link</a></p>`,
  };
}

export function deleteAccountEmail({
  to,
  url,
}: {
  to: string;
  url: string;
}): EmailMessage {
  return {
    to,
    subject: "Confirm deletion of your Texfolia account",
    text: `Confirm account deletion: ${url}. This permanently deletes your account and personal projects. If you did not request this, ignore this email.`,
    html: `<p>Confirm deletion of your Texfolia account and personal projects:</p><p><a href="${escapeHtml(url)}">Delete my account</a></p><p>If you did not request this, ignore this email.</p>`,
  };
}

export function mentionEmail({
  to,
  actorName,
  projectName,
  surface,
  excerpt,
  url,
}: {
  to: string;
  actorName: string;
  projectName: string;
  surface: "comment" | "scratchpad";
  excerpt: string;
  url: URL;
}): EmailMessage {
  const place =
    surface === "comment" ? "a review comment" : "the project scratchpad";
  const safeActorSubject = cleanSubjectText(actorName);
  const safeProjectSubject = cleanSubjectText(projectName);
  const safeActor = escapeHtml(actorName);
  const safeProject = escapeHtml(projectName);
  const safeExcerpt = escapeHtml(excerpt);
  const safeUrl = escapeHtml(url.href);
  const trimmedExcerpt = excerpt.trim();
  return {
    to,
    subject: `${safeActorSubject} mentioned you in ${safeProjectSubject} on Texfolia`,
    text: trimmedExcerpt
      ? `${actorName} mentioned you in ${place} on "${projectName}":\n\n"${trimmedExcerpt}"\n\nOpen in Texfolia: ${url.href}`
      : `${actorName} mentioned you in ${place} on "${projectName}". Open in Texfolia: ${url.href}`,
    html: trimmedExcerpt
      ? `<p><strong>${safeActor}</strong> mentioned you in ${place} on <strong>${safeProject}</strong>:</p><blockquote>${safeExcerpt}</blockquote><p><a href="${safeUrl}">Open in Texfolia</a></p>`
      : `<p><strong>${safeActor}</strong> mentioned you in ${place} on <strong>${safeProject}</strong>.</p><p><a href="${safeUrl}">Open in Texfolia</a></p>`,
  };
}
