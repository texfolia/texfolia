import { defineRelations, sql } from "drizzle-orm";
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
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import type { templateLicenses } from "#/lib/templates/hosted";

import * as authSchema from "./auth-schema";
import { organization, team, user } from "./auth-schema";

export * from "./auth-schema";

const NIL_UUID = sql`'00000000-0000-0000-0000-000000000000'::uuid`;

// Can edit, can comment, or can view. Collaborators, teams, share links, and
// the organization-wide level all grant one of these.
export const projectRole = pgEnum("project_role", [
  "editor",
  "commenter",
  "viewer",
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

export const project = pgTable(
  "project",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").references(() => user.id, {
      onDelete: "cascade",
    }),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    name: text("name").notNull(),
    // What every member of the owning organization may do, like Google Docs'
    // general access. Null means only the organization's owners and admins,
    // plus the people and teams granted access. Every member could edit before
    // roles existed, hence the default. Personal projects ignore it.
    organizationRole: projectRole("organization_role").default("editor"),
    // Cached from root texfolia.toml, keyed by its object_key: the compile
    // engine, so a build's first read of the tree skips a serial R2 GET, and
    // the main file (null for the default), so opening the project preloads it
    // alongside the config instead of after it.
    engine: text("engine"),
    mainFile: text("main_file"),
    engineConfigKey: text("engine_config_key"),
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
    uniqueIndex("project_owner_id_name_idx")
      .on(t.ownerId, t.name)
      .where(sql`${t.deletedAt} IS NULL`),
    index("project_organization_id_idx").on(t.organizationId),
    // The unique index above skips the trash.
    index("project_owner_id_idx").on(t.ownerId),
    index("project_deleted_at_idx")
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} IS NOT NULL`),
    // The project list pages through live projects newest first, so it reads
    // this index in order and stops at the page size instead of sorting.
    index("project_updated_at_id_idx")
      // ORDER BY ... DESC sorts nulls first; the index must match to be used.
      .on(t.updatedAt.desc().nullsFirst(), t.id.desc().nullsFirst())
      .where(sql`${t.deletedAt} IS NULL`),
    check(
      "project_owner_check",
      sql`(${t.ownerId} IS NOT NULL AND ${t.organizationId} IS NULL) OR (${t.ownerId} IS NULL AND ${t.organizationId} IS NOT NULL)`,
    ),
  ],
);

export const projectGit = pgTable("project_git", {
  projectId: uuid("project_id")
    .primaryKey()
    .references(() => project.id, { onDelete: "cascade" }),
  // Null only for legacy Texfolia-hosted repositories, which can be read, linked
  // to an empty remote or unlinked (NAT-413). New rows always have a remote.
  provider: text("provider"),
  url: text("url"),
  // Working clone of the remote, cached so actions need not re-clone.
  objectKey: text("object_key").notNull(),
  // Current branch, cached so opening a project needn't restore the repository.
  branch: text("branch"),
});

export const tag = pgTable(
  "tag",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
  },
  (t) => [unique("tag_user_name_unique").on(t.userId, t.name)],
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

// Deliberately independent of project: cleanup must survive owner cascades.
export const projectCollaboration = pgTable(
  "project_collaboration",
  {
    projectId: uuid("project_id").primaryKey(),
    // Set in the transaction that deletes files, until the room confirms it
    // dropped their documents. Other rooms of live projects are left asleep.
    cleanupRequestedAt: timestamp("cleanup_requested_at", {
      withTimezone: true,
    }),
  },
  (t) => [
    index("project_collaboration_cleanup_idx")
      .on(t.cleanupRequestedAt)
      .where(sql`${t.cleanupRequestedAt} IS NOT NULL`),
  ],
);

// Source object keys that a node stopped referencing. Like the registry above,
// it has no foreign key, so pending cleanup survives owner cascades. Every
// upload writes to a unique key, so a retired key is never reused; collection
// waits out in-flight readers, skips any key still referenced by a live node,
// deletes the objects, and removes the rows.
export const sourceGarbage = pgTable(
  "source_garbage",
  {
    id: bigint("id", { mode: "bigint" })
      .primaryKey()
      .generatedAlwaysAsIdentity(),
    projectId: uuid("project_id").notNull(),
    objectKey: text("object_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("source_garbage_project_id_idx").on(t.projectId, t.objectKey),
    index("source_garbage_created_at_idx").on(t.createdAt),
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
    objectKey: text("object_key"),
    sizeBytes: bigint("size_bytes", { mode: "bigint" }).notNull(),
    log: text("log"),
    // What the compiler read in the whole log (the Diagnostic list of
    // diagnostics-schema.ts), with how many it left out by kind. Null for jobs from
    // before the compiler parsed logs, and for jobs that never ran TeX.
    diagnostics: jsonb("diagnostics").$type<unknown>(),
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
    // Durable compile duration in milliseconds (survives timeline pruning).
    durationMs: integer("duration_ms"),
    // User-facing compile timeline: compiler stage timing plus browser preview
    // timing. Only the most recent jobs per project keep it.
    timing: jsonb("timing").$type<unknown>(),
  },
  (t) => [
    index("project_job_project_id_created_at_idx").on(t.projectId, t.createdAt),
    // Only recent jobs keep a timeline; pruning finds them without reading
    // the project's whole history.
    index("project_job_timing_idx")
      .on(t.projectId, t.createdAt)
      .where(sql`${t.timing} IS NOT NULL`),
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
    uniqueIndex("nodes_sibling_name_unique")
      .on(
        t.projectId,
        sql`coalesce(${t.parentId}, ${NIL_UUID})`,
        sql`lower(${t.name})`,
      )
      .where(sql`${t.deletedAt} IS NULL`),
    // Also serves project cascades, which include deleted nodes.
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

// People granted access to one project. On an organization project they must be
// members of the organization; the grant stops applying when they leave it.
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.userId] }),
    index("project_collaborator_user_id_idx").on(table.userId),
  ],
);

// Capability links. Anyone may redeem a view link; comment and edit links need
// an account. Only the token's SHA-256 is stored; the token itself is returned
// once, when the link is created.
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
    index("project_share_link_project_id_idx").on(table.projectId),
    index("project_share_link_created_by_idx").on(table.createdBy),
  ],
);

// An account that redeemed a share link. It has the link's role for as long as
// the link exists: revoking the link deletes these rows.
export const projectShareGrant = pgTable(
  "project_share_grant",
  {
    linkId: uuid("link_id")
      .notNull()
      .references(() => projectShareLink.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.linkId, table.userId] }),
    index("project_share_grant_project_id_user_id_idx").on(
      table.projectId,
      table.userId,
    ),
    index("project_share_grant_user_id_idx").on(table.userId),
  ],
);

// Teams of the owning organization granted access to one of its projects.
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

export const sharingLimitWindow = pgEnum("sharing_limit_window", [
  "minute",
  "day",
]);

/** Counts a user's outbound sharing emails in the current minute and day. */
export const sharingLimit = pgTable(
  "sharing_limit",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    window: sharingLimitWindow("window").notNull(),
    count: integer("count").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.window] })],
);

// Review comments anchored to a text range. `anchorStart` and `anchorEnd` are
// base64 Yjs relative positions in the file's collaboration document, so the
// range follows edits. `quote` keeps the original text for display after the
// range is deleted.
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
    anchorStart: text("anchor_start").notNull(),
    anchorEnd: text("anchor_end").notNull(),
    quote: text("quote").notNull(),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // Bumped by every change to the thread or its comments. The workspace
    // metadata poll uses it to notice changes.
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // commentsVersion reads MAX(updated_at) from the index alone.
    index("project_comment_thread_project_id_updated_at_idx").on(
      t.projectId,
      t.updatedAt,
    ),
    index("project_comment_thread_node_id_idx").on(t.nodeId),
    index("project_comment_thread_created_by_idx").on(t.createdBy),
    index("project_comment_thread_resolved_by_idx").on(t.resolvedBy),
  ],
);

export const projectComment = pgTable(
  "project_comment",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => projectCommentThread.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
  },
  (t) => [
    index("project_comment_thread_id_created_at_idx").on(
      t.threadId,
      t.createdAt,
    ),
    index("project_comment_author_id_idx").on(t.authorId),
  ],
);

// People explicitly mentioned in a review comment, keyed by stable user ID so
// profile renames stay current and access checks never rely on raw display names.
export const projectCommentMention = pgTable(
  "project_comment_mention",
  {
    commentId: uuid("comment_id")
      .notNull()
      .references(() => projectComment.id, { onDelete: "cascade" }),
    mentionedUserId: text("mentioned_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.commentId, t.mentionedUserId] }),
    index("project_comment_mention_user_id_idx").on(t.mentionedUserId),
  ],
);

// People currently mentioned in a project's collaborative Markdown scratchpad.
// Tracks active mentions so edits only notify newly added mentions.
export const projectScratchpadMention = pgTable(
  "project_scratchpad_mention",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    mentionedUserId: text("mentioned_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    mentionedBy: text("mentioned_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.projectId, t.mentionedUserId] }),
    index("project_scratchpad_mention_user_id_idx").on(t.mentionedUserId),
    index("project_scratchpad_mention_by_idx").on(t.mentionedBy),
  ],
);

export const notificationKind = pgEnum("notification_kind", [
  "comment_mention",
  "scratchpad_mention",
]);

/** Per-user in-app notifications, e.g. when mentioned in a comment or scratchpad. */
export const userNotification = pgTable(
  "user_notification",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    actorId: text("actor_id").references(() => user.id, {
      onDelete: "set null",
    }),
    kind: notificationKind("kind").notNull(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => project.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id").references(() => projectCommentThread.id, {
      onDelete: "cascade",
    }),
    commentId: uuid("comment_id").references(() => projectComment.id, {
      onDelete: "cascade",
    }),
    excerpt: text("excerpt").notNull().default(""),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("user_notification_user_id_created_at_idx").on(t.userId, t.createdAt),
    index("user_notification_user_id_read_at_idx").on(t.userId, t.readAt),
    index("user_notification_actor_id_idx").on(t.actorId),
    index("user_notification_project_id_idx").on(t.projectId),
    index("user_notification_thread_id_idx").on(t.threadId),
    index("user_notification_comment_id_idx").on(t.commentId),
  ],
);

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

export type AuditMetadataValue =
  | string
  | number
  | boolean
  | null
  | AuditMetadataValue[]
  | { [key: string]: AuditMetadataValue };

export type AuditMetadata = Record<string, AuditMetadataValue>;

/**
 * Append-only audit log of sensitive organization actions (invites, membership
 * and role changes, teams, billing, and org-owned project sharing).
 *
 * Writes are server-side only; org members cannot edit or delete entries.
 * Never store secrets, webhook secrets, access tokens, or raw share tokens in
 * `metadata`.
 */
export const organizationAuditEvent = pgTable(
  "organization_audit_event",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<AuditMetadata>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // The audit page reads one organization's events newest first.
    index("organization_audit_event_org_created_at_id_idx").on(
      t.organizationId,
      // ORDER BY ... DESC sorts nulls first; the index must match to be used.
      t.createdAt.desc().nullsFirst(),
      t.id.desc().nullsFirst(),
    ),
    index("organization_audit_event_actor_user_id_idx").on(t.actorUserId),
  ],
);

export const compileKey = pgTable(
  "compile_key",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    digest: text("digest").notNull().unique(),
    label: text("label").notNull(),
    suffix: text("suffix").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (key) => [index("compile_key_user_idx").on(key.userId)],
);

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

export const relations = defineRelations(
  {
    ...authSchema,
    projectRole,
    projectNodeKind,
    projectJobStatus,
    project,
    projectGit,
    tag,
    projectTag,
    projectCollaboration,
    sourceGarbage,
    projectJob,
    projectNode,
    projectCollaborator,
    projectShareLink,
    projectShareGrant,
    projectTeam,
    sharingLimitWindow,
    sharingLimit,
    projectCommentThread,
    projectComment,
    projectCommentMention,
    projectScratchpadMention,
    notificationKind,
    userNotification,
    aiRunStatus,
    aiRequestStatus,
    aiThreadVisibility,
    aiThreadMode,
    aiFindingKind,
    aiSettings,
    aiOrganizationSettings,
    aiOrganizationMember,
    aiThread,
    aiFinding,
    aiMessage,
    aiRun,
    aiMeterAttachment,
    aiRequest,
    organizationAuditEvent,
    compileKey,
    usageMeter,
    prepaidAccount,
    prepaidUsage,
    prepaidTopUp,
    userSettings,
    templateState,
    organizationTemplate,
  },
  (r) => ({
    organizationAuditEvent: {
      organization: r.one.organization({
        from: r.organizationAuditEvent.organizationId,
        to: r.organization.id,
      }),
      actor: r.one.user({
        from: r.organizationAuditEvent.actorUserId,
        to: r.user.id,
      }),
    },
    project: {
      collaborators: r.many.projectCollaborator(),
      shareGrants: r.many.projectShareGrant(),
      teams: r.many.projectTeam(),
      jobs: r.many.projectJob(),
      nodes: r.many.projectNode(),
      owner: r.one.user({
        from: r.project.ownerId,
        to: r.user.id,
      }),
      // Members come from authRelations once the parts merge in createDb.
      organization: r.one.organization({
        from: r.project.organizationId,
        to: r.organization.id,
      }),
      // Every user's labels; filter by tag.userId when reading.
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
    projectShareGrant: {
      link: r.one.projectShareLink({
        from: r.projectShareGrant.linkId,
        to: r.projectShareLink.id,
      }),
      project: r.one.project({
        from: r.projectShareGrant.projectId,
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
      ownedProjects: r.many.project({
        from: r.user.id,
        to: r.project.ownerId,
      }),
      projectCollaborations: r.many.projectCollaborator({
        from: r.user.id,
        to: r.projectCollaborator.userId,
      }),
    },
  }),
);
