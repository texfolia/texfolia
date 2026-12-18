import { query } from "@solidjs/router";
import * as v from "valibot";

import {
  getAccountAiSettings,
  saveAccountAiSettings,
} from "~/data/settings/account-settings.server";
import { requireSession } from "~/lib/auth/session";

export async function readAiSettings() {
  "use server";
  const { db, userId } = await requireSession("/settings/ai");
  return getAccountAiSettings(db, userId);
}

export const loadAiSettings = query(readAiSettings, "ai-settings");

export async function changeAiModel(input: string | null) {
  "use server";
  const model = v.parse(
    v.nullable(v.pipe(v.string(), v.minLength(1), v.maxLength(200))),
    input,
  );
  const { db, userId } = await requireSession("/settings/ai");
  return saveAccountAiSettings(db, userId, { kind: "model", model });
}
