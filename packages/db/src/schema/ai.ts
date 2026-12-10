import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { organization, user } from "../auth-schema";
import { projectCommentThread } from "./comments";
import { project } from "./projects";

export const aiRunStatus = pgEnum("ai_run_status", [
  "running",
  "succeeded",
  "failed",
  "aborted",
]);
export const aiRequestStatus = pgEnum("ai_request_status", [
  "pending",
  "priced",
  "reported",
  "needs_review",
]);
export const aiThreadVisibility = pgEnum("ai_thread_visibility", [
  "private",
  "shared",
]);
export const aiThreadMode = pgEnum("ai_thread_mode", [
  "edit",
  "research",
  "review",
]);
export const aiFindingKind = pgEnum("ai_finding_kind", ["research", "review"]);
const money = (name: string) => bigint(name, { mode: "number" });
const time = (name: string) => timestamp(name, { withTimezone: true });

export const aiSettings = pgTable(
  "ai_settings",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    defaultModel: text("default_model"),
    monthlyCapNanos: money("monthly_cap_nanos")
      .notNull()
      .default(20_000_000_000),
  },
  (t) => [
    check(
      "ai_cap_nonnegative",
      sql`${t.monthlyCapNanos} between 0 and 10000000000000`,
    ),
  ],
);

/**
 * An organization's AI controls. Only organization owners and admins change
 * them. The shared monthly cap bounds every member's usage billed to the
 * organization, on top of each member's own cap.
 */
export const aiOrganizationSettings = pgTable(
  "ai_organization_settings",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    monthlyCapNanos: money("monthly_cap_nanos")
      .notNull()
      .default(100_000_000_000),
    /** Models members may use when the organization pays; null allows all. */
    allowedModels: text("allowed_models").array(),
    /**
     * Whether owners and admins see the titles of members' private chats on
     * the usage page. Members are told in the chat while it is on.
     */
    privateChatTitlesVisible: boolean("private_chat_titles_visible")
      .notNull()
      .default(false),
  },
  (t) => [
    check(
      "ai_organization_cap_nonnegative",
      sql`${t.monthlyCapNanos} between 0 and 10000000000000`,
    ),
  ],
);

/**
 * One member's AI controls in an organization, for usage the organization pays
 * for. A missing row means the defaults: the assistant on and no member cap.
 */
export const aiOrganizationMember = pgTable(
  "ai_organization_member",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    assistantEnabled: boolean("assistant_enabled").notNull().default(true),
    /** Null leaves the member bounded only by the shared cap and their own. */
    monthlyCapNanos: money("monthly_cap_nanos"),
  },
  (t) => [
    primaryKey({ columns: [t.organizationId, t.userId] }),
    index("ai_organization_member_user_idx").on(t.userId),
    check(
      "ai_organization_member_cap_nonnegative",
      sql`${t.monthlyCapNanos} is null or ${t.monthlyCapNanos} between 0 and 10000000000000`,
    ),
  ],
);

export const aiThread = pgTable(
  "ai_thread",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    title: text("title").notNull().default("New chat"),
    model: text("model"),
    visibility: aiThreadVisibility("visibility").notNull().default("private"),
    mode: aiThreadMode("mode").notNull().default("edit"),
    activeRunId: text("active_run_id"),
    activeRunAt: time("active_run_at"),
    activeRunBy: text("active_run_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("ai_thread_user_project_idx").on(t.userId, t.projectId, t.updatedAt),
    index("ai_thread_project_visibility_idx").on(
      t.projectId,
      t.visibility,
      t.updatedAt,
    ),
    index("ai_thread_active_run_by_idx").on(t.activeRunBy),
  ],
);

export type AiFindingSource = {
  label: string;
  url?: string;
  doi?: string;
  arxivId?: string;
  isbn?: string;
  bibtex?: string;
  quote?: string;
};

/**
 * Structured research and review findings shared across a project's threads so
 * collaborators and subsequent agent runs can verify and reuse them.
 */
export const aiFinding = pgTable(
  "ai_finding",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id").references(() => aiThread.id, {
      onDelete: "set null",
    }),
    kind: aiFindingKind("kind").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull(),
    sources: jsonb("sources").$type<AiFindingSource[]>().notNull().default([]),
    commentThreadId: uuid("comment_thread_id").references(
      () => projectCommentThread.id,
      { onDelete: "set null" },
    ),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: time("created_at").notNull().defaultNow(),
    updatedAt: time("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("ai_finding_project_updated_idx").on(t.projectId, t.updatedAt),
    index("ai_finding_project_kind_idx").on(t.projectId, t.kind, t.updatedAt),
    index("ai_finding_thread_id_idx").on(t.threadId),
    index("ai_finding_comment_thread_id_idx").on(t.commentThreadId),
    index("ai_finding_created_by_idx").on(t.createdBy),
  ],
);

export const aiMessage = pgTable(
  "ai_message",
  {
    threadId: uuid("thread_id")
      .notNull()
      .references(() => aiThread.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    position: integer("position").notNull(),
    message: jsonb("message").$type<unknown>().notNull(),
    createdAt: time("created_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.threadId, t.id] }),
    uniqueIndex("ai_message_thread_position_idx").on(t.threadId, t.position),
  ],
);

// Billing records survive account/project deletion and retain the original payer.
export const aiRun = pgTable(
  "ai_run",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    clientRunId: text("client_run_id").notNull(),
    projectId: uuid("project_id").notNull(),
    /** The chat the run replied in; null for one-shot runs. Not a foreign key, like the project. */
    threadId: uuid("thread_id"),
    model: text("model").notNull(),
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    billingReferenceId: text("billing_reference_id"),
    prepaidMarkupBps: integer("prepaid_markup_bps"),
    routingFeeBps: integer("routing_fee_bps"),
    accountId: text("account_id").notNull(),
    gatewayId: text("gateway_id").notNull(),
    meterEventName: text("meter_event_name").notNull(),
    markupPercent: integer("markup_percent").notNull().default(20),
    status: aiRunStatus("status").notNull().default("running"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    createdAt: time("created_at").notNull().defaultNow(),
    finishedAt: time("finished_at"),
  },
  (t) => [
    // The trailing id lets the usage detail page by (created_at, id).
    index("ai_run_user_created_idx").on(t.userId, t.createdAt, t.id),
    // Payer-keyed spend: an organization's cap sums every run billed to it.
    index("ai_run_customer_created_idx").on(
      t.stripeCustomerId,
      t.createdAt,
      t.id,
    ),
    // One member's or one project's runs for a payer: member caps and the
    // usage detail filtered to a member or project.
    index("ai_run_customer_user_created_idx").on(
      t.stripeCustomerId,
      t.userId,
      t.createdAt,
      t.id,
    ),
    index("ai_run_customer_project_created_idx").on(
      t.stripeCustomerId,
      t.projectId,
      t.createdAt,
      t.id,
    ),
    index("ai_run_billing_reference_created_idx")
      .on(t.billingReferenceId, t.createdAt)
      .where(sql`${t.billingReferenceId} is not null`),
    uniqueIndex("ai_run_user_client_idx").on(t.userId, t.clientRunId),
    // Reconciliation looks for abandoned runs from the hourly cron, and again
    // from the BACKGROUND queue when a run is not yet ready to price.
    index("ai_run_status_created_idx").on(t.status, t.createdAt),
  ],
);

// Subscriptions known to have the AI usage price, so a run need not ask Stripe.
export const aiMeterAttachment = pgTable("ai_meter_attachment", {
  stripeSubscriptionId: text("stripe_subscription_id").primaryKey(),
  stripeCustomerId: text("stripe_customer_id").notNull(),
  priceId: text("price_id").notNull(),
  meterEventName: text("meter_event_name").notNull(),
  checkedAt: time("checked_at").notNull(),
});

export const aiRequest = pgTable(
  "ai_request",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => aiRun.id),
    logId: text("log_id").unique(),
    model: text("model").notNull(),
    /** The provider from the Gateway log, recorded when the request is priced. */
    provider: text("provider"),
    status: aiRequestStatus("status").notNull().default("pending"),
    reservedNanos: money("reserved_nanos").notNull(),
    baseCostNanos: money("base_cost_nanos"),
    chargedNanos: money("charged_nanos"),
    inputTokens: integer("input_tokens"),
    outputTokens: integer("output_tokens"),
    /** Input tokens read from the provider's prompt cache, as the response reported them. */
    cachedInputTokens: integer("cached_input_tokens"),
    /** Input tokens written to the provider's prompt cache, where it reports them. */
    cacheWriteInputTokens: integer("cache_write_input_tokens"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: time("next_attempt_at").notNull().defaultNow(),
    error: text("error"),
    createdAt: time("created_at").notNull().defaultNow(),
    reportedAt: time("reported_at"),
    reportStartedAt: time("report_started_at"),
  },
  (t) => [
    index("ai_request_retry_idx").on(t.status, t.nextAttemptAt),
    // Monthly spend joins each of the month's runs to its requests. Leading
    // with the run serves that join and the foreign key; the trailing columns
    // let the sums read only the index.
    index("ai_request_run_created_idx").on(
      t.runId,
      t.createdAt,
      t.status,
      t.chargedNanos,
      t.reservedNanos,
    ),
    check(
      "ai_request_nonnegative",
      sql`${t.reservedNanos} >= 0 AND (${t.chargedNanos} IS NULL OR ${t.chargedNanos} >= 0)`,
    ),
  ],
);
