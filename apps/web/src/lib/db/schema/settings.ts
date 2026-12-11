import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

import { user } from "../auth-schema";

/**
 * The latest valid copy of a user's settings.json and keybindings.json. Each
 * holds only what differs from the defaults. The user's Durable Object keeps
 * the live, mergeable Yjs documents and writes here after edits, so the server
 * and account export can read settings without it.
 *
 * A separate table rather than `user.additionalFields`: Better Auth puts the
 * user row in every session and its cookie cache, which should stay small.
 * The primary key is the foreign key, so it needs no other index.
 */
export const userSettings = pgTable(
  "user_settings",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    settings: jsonb("settings")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    keybindings: jsonb("keybindings")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    check(
      "user_settings_settings_object",
      sql`jsonb_typeof(${t.settings}) = 'object'`,
    ),
    check(
      "user_settings_keybindings_object",
      sql`jsonb_typeof(${t.keybindings}) = 'object'`,
    ),
    // The documents are small; this bounds a row if validation is bypassed.
    check(
      "user_settings_size",
      sql`pg_column_size(${t.settings}) + pg_column_size(${t.keybindings}) <= 1048576`,
    ),
  ],
);
