import type { Db } from "@texfolia/db";
import { aiFinding, type AiFindingSource, user } from "@texfolia/db/schema";
import { and, desc, eq } from "drizzle-orm";

import type { FindingKind } from "./threads";

const maxFindingsPerProject = 500;
const maxListedFindings = 50;

export async function saveProjectFinding({
  db,
  projectId,
  threadId,
  userId,
  kind,
  title,
  summary,
  sources,
  commentThreadId,
}: {
  db: Db;
  projectId: string;
  threadId?: string;
  userId: string;
  kind: FindingKind;
  title: string;
  summary: string;
  sources: AiFindingSource[];
  commentThreadId?: string;
}) {
  const existing = await db.$count(
    aiFinding,
    eq(aiFinding.projectId, projectId),
  );
  if (existing >= maxFindingsPerProject)
    throw new Error(
      `This project has reached the limit of ${maxFindingsPerProject} saved findings.`,
    );
  const [created] = await db
    .insert(aiFinding)
    .values({
      projectId,
      threadId: threadId ?? null,
      kind,
      title: title.trim(),
      summary: summary.trim(),
      sources,
      commentThreadId: commentThreadId ?? null,
      createdBy: userId,
    })
    .returning();
  if (!created) throw new Error("Could not save finding.");
  return {
    id: created.id,
    kind: created.kind,
    title: created.title,
    summary: created.summary,
    sources: created.sources,
    threadId: created.threadId,
    commentThreadId: created.commentThreadId,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function listProjectFindings({
  db,
  projectId,
  kind,
  limit = 25,
}: {
  db: Db;
  projectId: string;
  kind?: FindingKind;
  limit?: number;
}) {
  const count = Math.min(
    Math.max(1, Math.trunc(limit) || 25),
    maxListedFindings,
  );
  const rows = await db
    .select({
      id: aiFinding.id,
      kind: aiFinding.kind,
      title: aiFinding.title,
      summary: aiFinding.summary,
      sources: aiFinding.sources,
      threadId: aiFinding.threadId,
      commentThreadId: aiFinding.commentThreadId,
      createdByName: user.name,
      createdAt: aiFinding.createdAt,
    })
    .from(aiFinding)
    .leftJoin(user, eq(user.id, aiFinding.createdBy))
    .where(
      and(
        eq(aiFinding.projectId, projectId),
        kind ? eq(aiFinding.kind, kind) : undefined,
      ),
    )
    .orderBy(desc(aiFinding.updatedAt), desc(aiFinding.id))
    .limit(count);
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    title: row.title,
    summary:
      row.summary.length > 240 ? `${row.summary.slice(0, 239)}…` : row.summary,
    sourceCount: row.sources.length,
    threadId: row.threadId,
    commentThreadId: row.commentThreadId,
    createdByName: row.createdByName,
    createdAt: row.createdAt.toISOString(),
  }));
}

export async function readProjectFinding({
  db,
  projectId,
  findingId,
}: {
  db: Db;
  projectId: string;
  findingId: string;
}) {
  const [row] = await db
    .select({
      id: aiFinding.id,
      kind: aiFinding.kind,
      title: aiFinding.title,
      summary: aiFinding.summary,
      sources: aiFinding.sources,
      threadId: aiFinding.threadId,
      commentThreadId: aiFinding.commentThreadId,
      createdByName: user.name,
      createdAt: aiFinding.createdAt,
    })
    .from(aiFinding)
    .leftJoin(user, eq(user.id, aiFinding.createdBy))
    .where(
      and(eq(aiFinding.projectId, projectId), eq(aiFinding.id, findingId)),
    );
  if (!row) throw new Error("Finding not found.");
  return {
    id: row.id,
    kind: row.kind,
    title: row.title,
    summary: row.summary,
    sources: row.sources,
    threadId: row.threadId,
    commentThreadId: row.commentThreadId,
    createdByName: row.createdByName,
    createdAt: row.createdAt.toISOString(),
  };
}
