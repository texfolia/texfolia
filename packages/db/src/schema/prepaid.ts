import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const time = (name: string) => timestamp(name, { withTimezone: true });

export const usageMeter = pgEnum("usage_meter", ["storage", "compile", "ai"]);

// Reference IDs match Better Auth's subscription references. Keep the account
// and its ledger when a project, user, organization, or subscription is deleted.
export const prepaidAccount = pgTable("prepaid_account", {
  referenceId: text("reference_id").primaryKey(),
  organization: boolean("organization").notNull(),
  balanceNanos: bigint("balance_nanos", { mode: "bigint" })
    .notNull()
    .default(0n),
  storageThrough: time("storage_through"),
  storagePeriodStart: time("storage_period_start"),
  storagePeriodEnd: time("storage_period_end"),
  storagePlan: text("storage_plan", { enum: ["free", "pro", "team"] }),
  refillThresholdCents: integer("refill_threshold_cents"),
  refillAmountCents: integer("refill_amount_cents"),
  stripeCustomerId: text("stripe_customer_id"),
  refillPaymentMethod: text("refill_payment_method"),
  refillArmed: boolean("refill_armed").notNull().default(true),
  refillError: text("refill_error"),
});

export const prepaidUsage = pgTable(
  "prepaid_usage",
  {
    id: text("id").primaryKey(),
    referenceId: text("reference_id")
      .notNull()
      .references(() => prepaidAccount.referenceId),
    sourceId: text("source_id").notNull(),
    meter: usageMeter("meter").notNull(),
    periodStart: time("period_start").notNull(),
    includedUnits: numeric("included_units", {
      mode: "bigint",
      precision: 38,
      scale: 0,
    }).notNull(),
    reservedUnits: numeric("reserved_units", {
      mode: "bigint",
      precision: 38,
      scale: 0,
    }).notNull(),
    quotedNanos: bigint("quoted_nanos", { mode: "bigint" })
      .notNull()
      .default(0n),
    heldNanos: bigint("held_nanos", { mode: "bigint" }).notNull(),
    usedUnits: numeric("used_units", {
      mode: "bigint",
      precision: 38,
      scale: 0,
    }),
    overageUnits: numeric("overage_units", {
      mode: "bigint",
      precision: 38,
      scale: 0,
    }),
    debitedNanos: bigint("debited_nanos", { mode: "bigint" }),
    createdAt: time("created_at").notNull().defaultNow(),
    details: jsonb("details").$type<Record<string, string | number | null>>(),
    holdUntil: time("hold_until"),
  },
  (t) => [
    index("prepaid_usage_period_idx").on(t.referenceId, t.periodStart, t.meter),
    index("prepaid_usage_holds_idx")
      .on(t.referenceId, t.holdUntil)
      .where(sql`${t.usedUnits} is null`),
    check(
      "prepaid_usage_positive_units",
      sql`${t.includedUnits} >= 0 and ${t.reservedUnits} >= 0 and ${t.heldNanos} >= 0 and ${t.quotedNanos} >= 0 and ${t.usedUnits} >= 0 and ${t.overageUnits} between 0 and ${t.usedUnits} and ${t.debitedNanos} >= 0`,
    ),
  ],
);

export const prepaidTopUp = pgTable(
  "prepaid_top_up",
  {
    id: uuid("id").primaryKey(),
    referenceId: text("reference_id")
      .notNull()
      .references(() => prepaidAccount.referenceId),
    kind: text("kind", { enum: ["manual", "auto"] }).notNull(),
    state: text("state", { enum: ["pending", "paid", "failed", "review"] })
      .notNull()
      .default("pending"),
    amountCents: integer("amount_cents").notNull(),
    stripeCustomerId: text("stripe_customer_id").notNull(),
    paymentMethod: text("payment_method"),
    savePaymentMethod: boolean("save_payment_method").notNull().default(false),
    stripeSessionId: text("stripe_session_id").unique(),
    stripePaymentIntentId: text("stripe_payment_intent_id").unique(),
    createdAt: time("created_at").notNull().defaultNow(),
    refundedCents: integer("refunded_cents").notNull().default(0),
    paidAt: time("paid_at"),
  },
  (t) => [
    index("prepaid_top_up_account_idx").on(t.referenceId, t.createdAt),
    uniqueIndex("prepaid_top_up_pending_auto_idx")
      .on(t.referenceId)
      .where(sql`${t.kind} = 'auto' and ${t.state} in ('pending', 'review')`),
    check("prepaid_top_up_positive_amount", sql`${t.amountCents} > 0`),
  ],
);
