import { getRequestEvent, redirect } from "@solidjs/web";

import { hasSessionCookie } from "~/lib/auth/session-cookie";
import { authSearch } from "~/lib/auth/sign-in-search";

export function requestEvent() {
  const event = getRequestEvent();
  if (!event) throw new Error("Missing Solid request event");
  return event;
}

export async function readSession(event: ReturnType<typeof requestEvent>) {
  if (!hasSessionCookie(event.request.headers)) return null;
  const { response, headers } = await event.locals.web.auth.api.getSession({
    headers: event.request.headers,
    returnHeaders: true,
  });
  for (const cookie of headers.getSetCookie()) {
    event.response?.headers.append("Set-Cookie", cookie);
  }
  return response;
}

export function loginRedirect(redirectTo: string) {
  const search = new URLSearchParams({
    redirectTo: authSearch({ redirectTo }).redirectTo ?? "/projects",
  });
  return redirect<Response>(`/login?${search}`);
}
