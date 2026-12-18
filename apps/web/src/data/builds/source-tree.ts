import { and, eq, isNull, sql } from "drizzle-orm";
import * as v from "valibot";

import type { Db } from "~/db";
import { project, projectNode } from "~/db/schema";
import { SourceTree, type TreeNode } from "~/lib/builds/source-tree";
import { type CompileEngine, compileEngineSchema } from "~/lib/compile/engines";

/** The project's files, read in one query. Null when the project is gone. */
export async function readSourceTree(db: Db, projectId: string) {
  const rows = await db
    .select({
      engine: project.configEngine,
      configObjectKey: project.configObjectKey,
      id: projectNode.id,
      parentId: projectNode.parentId,
      name: projectNode.name,
      kind: projectNode.kind,
      objectKey: projectNode.objectKey,
      sizeBytes: projectNode.sizeBytes,
      updatedAt: projectNode.updatedAt,
    })
    .from(project)
    .leftJoin(
      projectNode,
      and(eq(projectNode.projectId, project.id), isNull(projectNode.deletedAt)),
    )
    .where(and(eq(project.id, projectId), isNull(project.deletedAt)));
  const [first] = rows;
  if (!first) return null;
  const nodes = new Map<string, TreeNode>();
  for (const row of rows)
    if (row.id && row.name !== null && row.kind && row.updatedAt)
      nodes.set(row.id, {
        id: row.id,
        projectId,
        parentId: row.parentId,
        name: row.name,
        kind: row.kind,
        objectKey: row.objectKey,
        sizeBytes: Number(row.sizeBytes ?? 0),
        updatedAt: row.updatedAt.getTime(),
      });
  return new SourceTree(
    nodes,
    v.is(compileEngineSchema, first.engine)
      ? { configKey: first.configObjectKey, engine: first.engine }
      : null,
  );
}

export function cacheProjectSettings(
  db: Db,
  projectId: string,
  configKey: string,
  engine: CompileEngine,
  mainFile: string | null,
) {
  return db
    .update(project)
    .set({
      configEngine: engine,
      configMainFile: mainFile,
      configObjectKey: configKey,
      // A cache fill is not activity: keep the dashboard order.
      updatedAt: sql`${project.updatedAt}`,
    })
    .where(eq(project.id, projectId));
}
