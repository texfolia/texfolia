import { query } from "@solidjs/router";

import { requireSession } from "~/lib/auth/session";

export async function getSettingsUser(path: string) {
  "use server";
  const { user } = await requireSession(path);

  const { id, name, email, image } = user;
  return { id, name, email, image: image ?? "" };
}

export const loadSettingsUser = query(getSettingsUser, "settings-user");
