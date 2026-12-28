import { and, eq, inArray, sql } from "drizzle-orm";

import { RequestError } from "#lib/request-error.ts";
import {
  announce,
  readDocument,
  reviseDocument,
  storedRevision,
} from "#lib/server/collaboration.ts";
import { planEdits } from "#lib/server/collaboration/doc.ts";
import type { Db } from "#lib/server/db/index.ts";
import { aiMetadata } from "#lib/server/db/schema.ts";
import { sha256Hex } from "#lib/server/projects/access.ts";
import { collectGarbage } from "#lib/server/projects/garbage.ts";
import type { ProjectChange } from "#lib/server/projects/tools.ts";
import {
  deleteProjectNode,
  listProjectNodes,
  type ProjectNodeWithPath,
  renameOrMoveProjectNode,
} from "#lib/server/projects/tree.ts";
import type { Services } from "#lib/server/services.ts";

/** What an agent changed is kept with its chat, and deleted with it. */
const NAMESPACE = "project-change";

type StoredChange = ProjectChange & { at: number; reverted?: true };

const changesOf = (threadId: string) =>
  and(eq(aiMetadata.threadId, threadId), eq(aiMetadata.namespace, NAMESPACE));

/** Keeps how to take a change back. Without it, the change itself still holds. */
export async function recordChange(
  db: Db,
  threadId: string,
  change: ProjectChange,
) {
  if (change.kind === "edit" && !change.undo.length) return undefined;
  const id = crypto.randomUUID();
  try {
    await db.insert(aiMetadata).values({
      threadId,
      namespace: NAMESPACE,
      key: id,
      value: { ...change, at: Date.now() } satisfies StoredChange,
    });
    return id;
  } catch (error) {
    console.error("An agent's change cannot be reverted", threadId, error);
    return undefined;
  }
}

/** The changes made in a chat, and whether each was taken back. */
export async function listChanges(db: Db, threadId: string) {
  return db
    .select({
      id: aiMetadata.key,
      path: sql<string>`${aiMetadata.value} ->> 'path'`,
      reverted: sql<boolean>`${aiMetadata.value} ? 'reverted'`,
    })
    .from(aiMetadata)
    .where(changesOf(threadId));
}

/**
 * Takes back changes that an agent made, all of them or none. A change that
 * someone has built on is refused, so that their work is never overwritten.
 */
export async function revertChanges(
  { db, s3 }: Pick<Services, "db" | "s3">,
  projectId: string,
  threadId: string,
  ids: string[],
) {
  const rows = await db
    .select()
    .from(aiMetadata)
    .where(and(changesOf(threadId), inArray(aiMetadata.key, ids)));
  if (rows.length !== new Set(ids).size)
    throw new RequestError(404, "Change not found");
  // Later changes were made to the result of earlier ones.
  const changes = rows
    .map(({ key, value }) => ({ id: key, ...(value as StoredChange) }))
    .filter(({ reverted }) => !reverted)
    .sort((a, b) => b.at - a.at);

  const plan = await planRevert(db, s3, projectId, changes);
  if (plan.problems.length)
    throw new RequestError(
      409,
      `Nothing was reverted. ${plan.problems.join(" ")}`,
    );

  /** Takes one step, and records it in case a later one fails. */
  const step = async (
    { id: nodeId, path }: ProjectNodeWithPath,
    kinds: ProjectChange["kind"][],
    take: () => Promise<unknown>,
  ) => {
    try {
      await take();
    } catch (error) {
      await announce(projectId, "project-changed");
      if (!(error instanceof RequestError)) throw error;
      throw new RequestError(
        error.status,
        `${path} could not be reverted: ${error.message}`,
      );
    }
    await db
      .update(aiMetadata)
      .set({ value: sql`${aiMetadata.value} || '{"reverted": true}'::jsonb` })
      .where(
        and(
          changesOf(threadId),
          inArray(
            aiMetadata.key,
            changes
              .filter((change) => kinds.includes(change.kind))
              .filter((change) => change.nodeId === nodeId)
              .map(({ id }) => id),
          ),
        ),
      );
  };

  for (const { node, undo } of plan.edits)
    await step(node, ["edit"], () =>
      reviseDocument(db, s3, projectId, node, (text) => {
        const undone = undoAll(text, undo);
        if (undone === null)
          throw new RequestError(409, changedSince(node.path));
        return undone;
      }),
    );
  for (const { node, to } of plan.moves)
    await step(node, ["move"], () =>
      renameOrMoveProjectNode(db, projectId, { nodeId: node.id, ...to }),
    );
  for (const { node, revision } of plan.deletions)
    await step(node, ["create", "edit", "move"], async () => {
      // Someone may have typed since the plan was made.
      const current = await currentText(db, s3, projectId, node.id);
      if (current?.revision !== revision)
        throw new RequestError(409, changedSince(node.path));
      await deleteProjectNode(db, projectId, node.id);
    });
  if (plan.deletions.length) await collectGarbage(db, s3, projectId);
  await announce(projectId, "project-changed");
}

type Undo = Extract<ProjectChange, { kind: "edit" }>["undo"];
type Place = Extract<ProjectChange, { kind: "move" }>["from"];

const changedSince = (path: string) => `${path} was changed there since.`;

function undoAll(text: string, undo: Undo[]) {
  let current = text;
  for (const edits of undo) {
    const plan = planEdits(current, edits);
    if (!plan.ok) return null;
    current = plan.text;
  }
  return current;
}

/** Works out every step before the first one is taken. */
async function planRevert(
  db: Db,
  s3: Services["s3"],
  projectId: string,
  changes: ProjectChange[],
) {
  const nodes = await listProjectNodes(db, projectId);
  const problems: string[] = [];
  const edits: { node: ProjectNodeWithPath; undo: Undo[] }[] = [];
  const moves: { node: ProjectNodeWithPath; to: Place }[] = [];
  const deletions: { node: ProjectNodeWithPath; revision: string }[] = [];

  for (const [nodeId, own] of Map.groupBy(changes, (item) => item.nodeId)) {
    const node = nodes.find(({ id }) => id === nodeId);
    if (!node) {
      problems.push(`${own[0]!.path} was deleted.`);
      continue;
    }
    const undo = own.flatMap((change) =>
      change.kind === "edit" ? [change.undo] : [],
    );
    const creation = own.find((change) => change.kind === "create");
    const current =
      undo.length || creation
        ? await currentText(db, s3, projectId, nodeId)
        : null;
    if (undo.length || creation) {
      const undone =
        current?.text === undefined ? null : undoAll(current.text, undo);
      if (undo.length && undone === null) {
        problems.push(changedSince(node.path));
        continue;
      }
      if (creation) {
        const created =
          undone === null ? current?.revision : await sha256Hex(undone);
        if (created !== creation.revision) {
          problems.push(`${node.path} was changed since it was created.`);
          continue;
        }
        deletions.push({ node, revision: current!.revision });
        continue;
      }
      edits.push({ node, undo });
    }

    let place: Place = { name: node.name, parentId: node.parentId };
    const steps = own.filter((change) => change.kind === "move");
    for (const { from, to } of steps) {
      if (place.name !== to.name || place.parentId !== to.parentId) {
        problems.push(`${node.path} was moved since.`);
        break;
      }
      place = from;
    }
    if (!steps.length) continue;
    const { name, parentId } = place;
    if (parentId && !nodes.some(({ id }) => id === parentId))
      problems.push(`The folder that ${node.path} came from was deleted.`);
    else if (
      nodes.some(
        (other) =>
          other.id !== nodeId &&
          other.parentId === parentId &&
          other.name.toLowerCase() === name.toLowerCase(),
      )
    )
      problems.push(`Another file is where ${node.path} came from.`);
    else moves.push({ node, to: place });
  }
  return { problems, edits, moves, deletions };
}

/** A file as it is now. Binary files have a revision and no text. */
async function currentText(
  db: Db,
  s3: Services["s3"],
  projectId: string,
  nodeId: string,
): Promise<{ text?: string; revision: string } | null> {
  const node = (await listProjectNodes(db, projectId)).find(
    ({ id }) => id === nodeId,
  );
  if (!node) return null;
  return node.kind === "text"
    ? readDocument(db, s3, projectId, node)
    : { revision: storedRevision(node) };
}
