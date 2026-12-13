import { query } from "@solidjs/router";

import { loginRedirect, readSession, requestEvent } from "#/lib/auth/session";

export async function getSettingsUser(path: string) {
  "use server";
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect(path);

  const { id, name, email, image } = session.user;
  return { id, name, email, image: image ?? "" };
}

export const loadSettingsUser = query(getSettingsUser, "settings-user");
