import { getRequestEvent, redirect } from "@solidjs/web";
import { getSessionCookie } from "better-auth/cookies";

import { loginPath } from "~/lib/auth/sign-in-search";
import type { WebRequestContext } from "~/server/web-request.server";

export function requestEvent() {
  const event = getRequestEvent();
  if (!event) throw new Error("Missing Solid request event");
  return event;
}

export async function fetchSession(
  web: WebRequestContext,
  request: Request,
  setCookie: (cookie: string) => void,
) {
  if (!getSessionCookie(request)) return null;
  const { response, headers } = await web.auth.api.getSession({
    headers: request.headers,
    returnHeaders: true,
  });
  for (const cookie of headers.getSetCookie()) setCookie(cookie);
  return response;
}

export function readSession(event: ReturnType<typeof requestEvent>) {
  return (event.locals.session ??= fetchSession(
    event.locals.web,
    event.request,
    (cookie) => event.response?.headers.append("Set-Cookie", cookie),
  ));
}

export function loginRedirect(redirectTo: string) {
  return redirect<Response>(loginPath(redirectTo));
}

export async function requireSession(redirectTo: string) {
  const event = requestEvent();
  const session = await readSession(event);
  if (!session) throw loginRedirect(redirectTo);
  return {
    event,
    db: event.locals.web.db,
    user: session.user,
    userId: session.user.id,
  };
}
