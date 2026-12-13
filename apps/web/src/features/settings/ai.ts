import { query } from "@solidjs/router";
import * as v from "valibot";

import { loginRedirect, readSession, requestEvent } from "#/lib/auth/session";
import {
  getAccountAiSettings,
  saveAccountAiSettings,
} from "#/features/settings/account-settings.server";

async function settingsSession() {
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect("/settings/ai");
  return { db: event.locals.web.db, userId: session.user.id };
}

export async function readAiSettings() {
  "use server";
  const { db, userId } = await settingsSession();
  return getAccountAiSettings(db, userId);
}

export const loadAiSettings = query(readAiSettings, "ai-settings");

export async function changeAiModel(input: string | null) {
  "use server";
  const model = v.parse(
    v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(200))),
    input,
  );
  const { db, userId } = await settingsSession();
  return saveAccountAiSettings(db, userId, { kind: "model", model });
}
