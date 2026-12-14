import { query } from "@solidjs/router";
import { redirect } from "@solidjs/web";
import * as v from "valibot";

import { readConsentRequest } from "~/features/mcp/consent.server";
import { loginRedirect, readSession, requestEvent } from "~/lib/auth/session";

const consentQuerySchema = v.pipe(v.string(), v.maxLength(16_384));
const invitationIdSchema = v.pipe(v.string(), v.minLength(1));

export async function getAccountId() {
  "use server";
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (session)
    event.response?.headers.set("Cache-Control", "private, no-store");
  return session?.user.id ?? null;
}

export const loadAccountId = query(getAccountId, "account-id");

export async function getConsent(rawSearch: string) {
  "use server";
  const search = v.safeParse(consentQuerySchema, rawSearch);
  if (!search.success) return null;
  const event = requestEvent();
  let consent: Awaited<ReturnType<typeof readConsentRequest>>;
  try {
    consent = await readConsentRequest(
      event.locals.web.auth,
      event.request.headers,
      search.output,
    );
  } catch {
    return null;
  }
  if (!consent.signedIn) {
    const query = new URLSearchParams(search.output).toString();
    throw redirect(`/login?${query}`);
  }
  return consent;
}

export async function getInvitation(id: string) {
  "use server";
  const invitationId = v.parse(invitationIdSchema, id);
  const event = requestEvent();
  if (!(await readSession(event))) {
    throw loginRedirect(
      `/accept-invitation/${encodeURIComponent(invitationId)}`,
    );
  }
  try {
    return await event.locals.web.auth.api.getInvitation({
      query: { id: invitationId },
      headers: event.request.headers,
    });
  } catch {
    return null;
  }
}

export const loadConsent = query(getConsent, "oauth-consent");
export const loadInvitation = query(getInvitation, "organization-invitation");
