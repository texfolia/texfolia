import {
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

import type { templateLicenses } from "#/lib/templates/hosted";

import { organization } from "../auth-schema";

export const templateState = pgEnum("organization_template_state", [
  "preparing",
  "draft",
  "published",
]);

export const organizationTemplate = pgTable(
  "organization_template",
  {
    id: uuid("id").primaryKey(),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "set null",
    }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    license: text("license")
      .$type<(typeof templateLicenses)[number]>()
      .notNull(),
    paths: text("paths").array().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    state: templateState("state").notNull(),
  },
  (table) => [unique().on(table.organizationId, table.slug)],
);
