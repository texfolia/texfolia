import type { ModelMessage, TokenUsage } from "@tanstack/ai";
import { defineRelations, sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type { AgentRunRequest } from "#lib/projects/agent-settings.ts";
import type { CompileDiagnostic } from "#lib/server/compile/protocol.ts";

import * as authSchema from "./auth-schema";
import { organization, team, user } from "./auth-schema";

export * from "./auth-schema";

const NIL_UUID = sql`'00000000-0000-0000-0000-000000000000'::uuid`;
const units = (name: string) =>
  numeric(name, { mode: "bigint", precision: 38, scale: 0 });

export const projectRole = pgEnum("project_role", [
  "editor",
  "reviewer",
  "viewer",
]);

export const projectCommentKind = pgEnum("project_comment_kind", [
  "comment",
  "suggestion",
]);

export const projectCommentStatus = pgEnum("project_comment_status", [
  "open",
  "resolved",
  "accepted",
  "rejected",
]);

export const projectNodeKind = pgEnum("project_node_kind", [
  "folder",
  "text",
  "binary",
]);

export const projectJobStatus = pgEnum("project_job_status", [
  "queued",
  "running",
  "succeeded",
  "failed",
]);

export const aiRunStatus = pgEnum("ai_run_status", [
  "running",
  "interrupted",
  "completed",
  "failed",
  "aborted",
]);

export const aiInterruptStatus = pgEnum("ai_interrupt_status", [
  "pending",
  "resolved",
  "cancelled",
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

export const usageMeter = pgEnum("usage_meter", ["storage", "compile", "ai"]);

export const creditEntryKind = pgEnum("credit_entry_kind", [
  "top_up",
  "refund",
  "usage",
]);

export const creditEntryState = pgEnum("credit_entry_state", [
  "pending",
  "settled",
  "failed",
  "review",
]);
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("ai_thread_user_project_idx").on(t.userId, t.projectId, t.updatedAt),
    index("ai_thread_project_visibility_idx").on(
      t.projectId,
      t.visibility,
      t.updatedAt,
    ),
  ],
);

/** One turn of an agent, from a request until it finishes or waits for approval. */
export const aiRun = pgTable(
  "ai_run",
  {
    // The client names its runs, so it can rejoin one that it lost.
    id: text("id").primaryKey(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => aiThread.id, { onDelete: "cascade" }),
    parentRunId: text("parent_run_id"),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    model: text("model").notNull().default(""),
    request: jsonb("request").$type<AgentRunRequest>(),
    status: aiRunStatus("status").notNull().default("running"),
    cancelRequested: boolean("cancel_requested"),
    error: text("error"),
    errorCode: text("error_code"),
    usage: jsonb("usage").$type<TokenUsage>(),
    startedAt: timestamp("started_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("ai_run_thread_started_idx").on(t.threadId, t.startedAt),
    index("ai_run_user_started_idx").on(t.userId, t.startedAt),
  ],
);

/** What the model has seen and said in a thread, in TanStack AI's format. */
export const aiTranscript = pgTable("ai_transcript", {
  threadId: uuid("thread_id")
    .primaryKey()
    .references(() => aiThread.id, { onDelete: "cascade" }),
  messages: jsonb("messages").$type<ModelMessage[]>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Tool calls that wait, or waited, for someone's approval. */
export const aiInterrupt = pgTable(
  "ai_interrupt",
  {
    threadId: uuid("thread_id")
      .notNull()
      .references(() => aiThread.id, { onDelete: "cascade" }),
    // Named after a tool call, which some models only number within a thread.
    id: text("id").notNull(),
    runId: text("run_id").notNull(),
    status: aiInterruptStatus("status").notNull().default("pending"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    response: jsonb("response").$type<unknown>(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.threadId, t.id] }),
    index("ai_interrupt_run_idx").on(t.runId),
  ],
);

/** Checkpoints that TanStack AI keeps between runs, such as a compaction. */
export const aiMetadata = pgTable(
  "ai_metadata",
  {
    threadId: uuid("thread_id")
      .notNull()
      .references(() => aiThread.id, { onDelete: "cascade" }),
    namespace: text("namespace").notNull(),
    key: text("key").notNull(),
    value: jsonb("value").$type<unknown>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.threadId, t.namespace, t.key] })],
);

export const creditEntry = pgTable(
  "credit_entry",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: creditEntryKind("kind").notNull(),
    state: creditEntryState("state").notNull().default("settled"),
    amountNanos: bigint("amount_nanos", { mode: "bigint" })
      .notNull()
      .default(0n),
    meter: usageMeter("meter"),
    units: units("units"),
    includedUnits: units("included_units"),
    quotedNanos: bigint("quoted_nanos", { mode: "bigint" }),
    periodStart: timestamp("period_start", { withTimezone: true }),
    holdUntil: timestamp("hold_until", { withTimezone: true }),
    userId: text("user_id"),
    projectId: uuid("project_id"),
    runId: text("run_id"),
    details: jsonb("details").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("credit_entry_account_idx").on(t.accountId, t.state, t.kind),
    index("credit_entry_usage_idx")
      .on(t.accountId, t.meter, t.periodStart)
      .where(sql`${t.kind} = 'usage'`),
    index("credit_entry_storage_idx")
      .on(t.accountId, t.createdAt)
      .where(sql`${t.meter} = 'storage'`),
    index("credit_entry_ai_user_idx")
      .on(t.userId, t.createdAt)
      .where(sql`${t.meter} = 'ai'`),
    index("credit_entry_ai_account_idx")
      .on(t.accountId, t.createdAt)
      .where(sql`${t.meter} = 'ai'`),
    index("credit_entry_ai_pending_idx")
      .on(t.createdAt)
      .where(sql`${t.meter} = 'ai' and ${t.state} = 'pending'`),
    index("credit_entry_run_id_idx")
      .on(t.runId)
      .where(sql`${t.runId} is not null`),
    uniqueIndex("credit_entry_auto_refill_idx")
      .on(t.accountId)
      .where(
        sql`${t.kind} = 'top_up' and ${t.state} in ('pending', 'review') and ${t.details} ->> 'auto' = 'true'`,
      ),
    check(
      "credit_entry_usage_check",
      sql`${t.kind} <> 'usage' or (${t.meter} is not null and ${t.units} >= 0 and ${t.includedUnits} >= 0 and ${t.quotedNanos} >= 0 and ${t.periodStart} is not null)`,
    ),
    check(
      "credit_entry_sign_check",
      sql`case when ${t.kind} = 'top_up' then ${t.amountNanos} >= 0 else ${t.amountNanos} <= 0 end`,
    ),
  ],
);

export const stripeWebhookEvent = pgTable("stripe_webhook_event", {
  eventId: text("event_id").primaryKey(),
  type: text("type").notNull(),
  processedAt: timestamp("processed_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const project = pgTable(
  "project",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, {
        onDelete: "cascade",
      }),
    name: text("name").notNull(),
    memberRole: projectRole("member_role").default("editor"),
    gitUrl: text("git_url"),
    gitObjectKey: text("git_object_key"),
    gitBranch: text("git_branch"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("project_organization_id_name_idx")
      .on(t.organizationId, t.name)
      .where(sql`${t.deletedAt} IS NULL`),
    index("project_organization_id_idx").on(t.organizationId),
    index("project_deleted_at_idx")
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
    index("project_updated_at_id_idx")
      .on(t.updatedAt.desc().nullsFirst(), t.id.desc().nullsFirst())
      .where(sql`${t.deletedAt} IS NULL`),
    check(
      "project_git_check",
      sql`(${t.gitUrl} IS NULL) = (${t.gitObjectKey} IS NULL)`,
    ),
  ],
);

export const projectCollaborator = pgTable(
  "project_collaborator",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: projectRole("role").notNull().default("viewer"),
    shareLinkId: uuid("share_link_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    unique("project_collaborator_source_unique")
      .on(table.projectId, table.userId, table.shareLinkId)
      .nullsNotDistinct(),
    index("project_collaborator_user_id_idx").on(table.userId),
    foreignKey({
      name: "project_collaborator_share_link_fk",
      columns: [table.projectId, table.shareLinkId, table.role],
      foreignColumns: [
        projectShareLink.projectId,
        projectShareLink.id,
        projectShareLink.role,
      ],
    })
      .onDelete("cascade")
      .onUpdate("cascade"),
    index("project_collaborator_share_link_id_idx")
      .on(table.shareLinkId)
      .where(sql`${table.shareLinkId} IS NOT NULL`),
  ],
);

export const projectCommentThread = pgTable(
  "project_comment_thread",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => projectNode.id, { onDelete: "cascade" }),
    kind: projectCommentKind("kind").notNull().default("comment"),
    status: projectCommentStatus("status").notNull().default("open"),
    quote: text("quote"),
    contextBefore: text("context_before"),
    contextAfter: text("context_after"),
    fromOffset: integer("from_offset"),
    toOffset: integer("to_offset"),
    startLine: integer("start_line"),
    endLine: integer("end_line"),
    suggestedText: text("suggested_text"),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    authorName: text("author_name").notNull(),
    createdByAgent: boolean("created_by_agent").notNull().default(false),
    resolvedById: text("resolved_by_id").references(() => user.id, {
      onDelete: "set null",
    }),
    resolvedByName: text("resolved_by_name"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("project_comment_thread_project_status_idx").on(
      t.projectId,
      t.status,
      t.updatedAt,
    ),
    index("project_comment_thread_node_idx").on(
      t.projectId,
      t.nodeId,
      t.createdAt,
    ),
    index("project_comment_thread_author_idx").on(t.authorId),
    check(
      "project_comment_thread_kind_suggestion_check",
      sql`(${t.kind} = 'comment' AND ${t.suggestedText} IS NULL) OR (${t.kind} = 'suggestion' AND ${t.suggestedText} IS NOT NULL AND ${t.quote} IS NOT NULL)`,
    ),
    check(
      "project_comment_thread_offsets_check",
      sql`(${t.fromOffset} IS NULL AND ${t.toOffset} IS NULL) OR (${t.fromOffset} IS NOT NULL AND ${t.toOffset} IS NOT NULL AND ${t.fromOffset} >= 0 AND ${t.toOffset} >= ${t.fromOffset})`,
    ),
    check(
      "project_comment_thread_lines_check",
      sql`(${t.startLine} IS NULL AND ${t.endLine} IS NULL) OR (${t.startLine} IS NOT NULL AND ${t.endLine} IS NOT NULL AND ${t.startLine} >= 1 AND ${t.endLine} >= ${t.startLine})`,
    ),
  ],
);

export const projectComment = pgTable(
  "project_comment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => projectCommentThread.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    authorId: text("author_id").references(() => user.id, {
      onDelete: "set null",
    }),
    authorName: text("author_name").notNull(),
    createdByAgent: boolean("created_by_agent").notNull().default(false),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("project_comment_thread_created_idx").on(t.threadId, t.createdAt),
    index("project_comment_project_idx").on(t.projectId),
    index("project_comment_author_idx").on(t.authorId),
  ],
);

export const projectJob = pgTable(
  "project_job",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    status: projectJobStatus("status").notNull().default("queued"),
    requestDigest: text("request_digest"),
    // The source objects a running build reads, which must not be deleted yet.
    sourceKeys: jsonb("source_keys").$type<string[]>(),
    objectKey: text("object_key"),
    sizeBytes: bigint("size_bytes", { mode: "bigint" }).notNull(),
    log: text("log"),
    diagnostics: jsonb("diagnostics").$type<CompileDiagnostic[]>(),
    omittedDiagnostics: jsonb("omitted_diagnostics").$type<unknown>(),
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    durationMs: integer("duration_ms"),
    timeline: jsonb("timeline").$type<{
      synctexKey?: string;
      /** The paths of every file the build made. */
      outputs?: string[];
      stale?: boolean;
    }>(),
  },
  (t) => [
    index("project_job_project_id_created_at_idx").on(t.projectId, t.createdAt),
    index("project_job_timeline_idx")
      .on(t.projectId, t.createdAt)
      .where(sql`${t.timeline} IS NOT NULL`),
    check(
      "project_job_object_size_check",
      sql`${t.sizeBytes} >= 0 AND (${t.objectKey} IS NOT NULL OR ${t.sizeBytes} = 0)`,
    ),
    check(
      "project_job_duration_ms_check",
      sql`${t.durationMs} IS NULL OR ${t.durationMs} >= 0`,
    ),
  ],
);

/**
 * Stored objects that nothing should need any more. Rows are written in the
 * transaction that drops the last reference and removed with the object.
 */
export const objectGarbage = pgTable(
  "object_garbage",
  {
    // "documents" names files whose live document the collaboration Worker has.
    bucket: text("bucket", {
      enum: ["sources", "artifacts", "documents"],
    }).notNull(),
    // An object key, or a prefix when it ends in "/".
    key: text("key").notNull(),
    organizationId: text("organization_id").notNull(),
    projectId: uuid("project_id").notNull(),
    deleteAfter: timestamp("delete_after", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.bucket, t.key] }),
    index("object_garbage_delete_after_idx").on(t.deleteAfter),
    index("object_garbage_project_id_idx").on(t.projectId),
  ],
);

export const projectNode = pgTable(
  "project_node",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    name: text("name").notNull(),
    kind: projectNodeKind("kind").notNull(),
    objectKey: text("object_key"),
    // Set while the live document has edits that object_key does not hold.
    draft: boolean("draft").notNull().default(false),
    sizeBytes: bigint("size_bytes", { mode: "bigint" }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    check(
      "project_node_object_size_check",
      sql`${t.sizeBytes} >= 0 AND (${t.objectKey} IS NOT NULL OR ${t.sizeBytes} = 0)`,
    ),
    unique("project_node_project_id_id_unique").on(t.projectId, t.id),
    foreignKey({
      name: "project_node_parent_fk",
      columns: [t.projectId, t.parentId],
      foreignColumns: [t.projectId, t.id],
    }).onDelete("cascade"),
    uniqueIndex("nodes_sibling_name_unique")
      .on(
        t.projectId,
        sql`coalesce(${t.parentId}, ${NIL_UUID})`,
        sql`lower(${t.name})`,
      )
      .where(sql`${t.deletedAt} IS NULL`),
    index("project_node_project_id_object_key_idx").on(
      t.projectId,
      t.objectKey,
    ),
    check(
      "nodes_kind_payload_check",
      sql`(${t.kind} = 'folder' AND ${t.objectKey} IS NULL AND ${t.sizeBytes} = 0)
        OR ${t.kind} = 'text'
        OR (${t.kind} = 'binary' AND ${t.objectKey} IS NOT NULL)`,
    ),
  ],
);

export const projectShareLink = pgTable(
  "project_share_link",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    role: projectRole("role").notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("project_share_link_project_id_id_role_unique").on(
      table.projectId,
      table.id,
      table.role,
    ),
    index("project_share_link_created_by_idx").on(table.createdBy),
  ],
);

export const projectTag = pgTable(
  "project_tag",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tag.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.tagId] }),
    index("project_tag_tag_id_idx").on(t.tagId),
  ],
);

export const projectTeam = pgTable(
  "project_team",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    role: projectRole("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.teamId] }),
    index("project_team_team_id_idx").on(table.teamId),
  ],
);

export const tag = pgTable(
  "tag",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("#6b7280"),
  },
  (t) => [
    unique("tag_user_name_unique").on(t.userId, t.name),
    check("tag_color_hex", sql`${t.color} ~ '^#[0-9a-f]{6}$'`),
  ],
);

export const relations = defineRelations(
  {
    ...authSchema,
    aiInterrupt,
    aiMetadata,
    aiRun,
    aiThread,
    aiTranscript,
    creditEntry,
    objectGarbage,
    project,
    projectCollaborator,
    projectComment,
    projectCommentThread,
    projectJob,
    projectNode,
    projectShareLink,
    projectTag,
    projectTeam,
    stripeWebhookEvent,
    tag,
  },
  (r) => ({
    project: {
      collaborators: r.many.projectCollaborator(),
      commentThreads: r.many.projectCommentThread(),
      teams: r.many.projectTeam(),
      jobs: r.many.projectJob(),
      nodes: r.many.projectNode(),
      organization: r.one.organization({
        from: r.project.organizationId,
        to: r.organization.id,
      }),
      tags: r.many.tag({
        from: r.project.id.through(r.projectTag.projectId),
        to: r.tag.id.through(r.projectTag.tagId),
      }),
    },
    projectCollaborator: {
      project: r.one.project({
        from: r.projectCollaborator.projectId,
        to: r.project.id,
      }),
      user: r.one.user({
        from: r.projectCollaborator.userId,
        to: r.user.id,
      }),
    },
    projectCommentThread: {
      project: r.one.project({
        from: r.projectCommentThread.projectId,
        to: r.project.id,
      }),
      node: r.one.projectNode({
        from: r.projectCommentThread.nodeId,
        to: r.projectNode.id,
      }),
      author: r.one.user({
        from: r.projectCommentThread.authorId,
        to: r.user.id,
      }),
      resolvedBy: r.one.user({
        from: r.projectCommentThread.resolvedById,
        to: r.user.id,
      }),
      comments: r.many.projectComment({
        from: r.projectCommentThread.id,
        to: r.projectComment.threadId,
      }),
    },
    projectComment: {
      thread: r.one.projectCommentThread({
        from: r.projectComment.threadId,
        to: r.projectCommentThread.id,
      }),
      project: r.one.project({
        from: r.projectComment.projectId,
        to: r.project.id,
      }),
      author: r.one.user({
        from: r.projectComment.authorId,
        to: r.user.id,
      }),
    },
    projectJob: {
      project: r.one.project({
        from: r.projectJob.projectId,
        to: r.project.id,
      }),
    },
    projectShareLink: {
      project: r.one.project({
        from: r.projectShareLink.projectId,
        to: r.project.id,
      }),
    },

    projectTeam: {
      project: r.one.project({
        from: r.projectTeam.projectId,
        to: r.project.id,
      }),
      team: r.one.team({
        from: r.projectTeam.teamId,
        to: r.team.id,
      }),
    },
    projectNode: {
      children: r.many.projectNode({
        from: r.projectNode.id,
        to: r.projectNode.parentId,
      }),
      parent: r.one.projectNode({
        from: r.projectNode.parentId,
        to: r.projectNode.id,
      }),
      project: r.one.project({
        from: r.projectNode.projectId,
        to: r.project.id,
      }),
    },
    user: {
      projectCollaborations: r.many.projectCollaborator({
        from: r.user.id,
        to: r.projectCollaborator.userId,
      }),
    },
  }),
);
