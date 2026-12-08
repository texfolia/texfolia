import {
  type CompileEngine,
  compileEngineSchema,
  defaultCompileEngine,
} from "@texfolia/contracts";
import {
  type CompileSource,
  maxCompileSources,
} from "@texfolia/contracts/compiler";
import type { Db } from "@texfolia/db";
import { project, projectNode } from "@texfolia/db/schema";
import { CONFIG_FILENAME } from "@texfolia/latex";
import { and, eq, isNull } from "drizzle-orm";
import * as v from "valibot";

import { projectMetadataVersion } from "#/lib/projects/metadata";
import {
  assertProjectSourcePaths,
  projectNodePaths,
} from "#/lib/projects/paths";

export type TreeNode = {
  id: string;
  projectId: string;
  parentId: string | null;
  name: string;
  kind: "folder" | "text" | "binary";
  objectKey: string | null;
  sizeBytes: number;
  updatedAt: number;
};

/** A text file's saved version, as the collaboration room knows it. */
export type SavedSource = {
  nodeId: string;
  objectKey: string | null;
  updatedAt: number;
  /** Known when the room just wrote it. */
  sizeBytes?: number;
};

/** The engine cached on the project row, keyed by its texfolia.toml version. */
export type CachedEngine = { configKey: string | null; engine: CompileEngine };

/** The project's files, read in one query. Null when the project is gone. */
export async function readSourceTree(db: Db, projectId: string) {
  const rows = await db
    .select({
      engine: project.engine,
      engineConfigKey: project.engineConfigKey,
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
      ? { configKey: first.engineConfigKey, engine: first.engine }
      : null,
  );
}

/**
 * A project's files as a build needs them. ProjectBuilds keeps one between
 * builds and updates it from the room's saves, so a build need not read every
 * node from Postgres.
 */
export class SourceTree {
  readonly loadedAt = Date.now();

  constructor(
    private readonly nodes: Map<string, TreeNode>,
    public engine: CachedEngine | null,
  ) {}

  /**
   * Records a text file's saved version. False when the tree can't tell
   * whether that version is current: an unknown file, or a newer version of
   * unknown size.
   */
  apply(source: SavedSource) {
    const node = this.nodes.get(source.nodeId);
    if (!node || node.kind !== "text") return false;
    if (node.objectKey === source.objectKey) {
      node.updatedAt = Math.max(node.updatedAt, source.updatedAt);
      return true;
    }
    // The newer of the two versions wins, and a newer one needs its size.
    if (source.updatedAt < node.updatedAt) return true;
    if (source.sizeBytes === undefined) return false;
    node.objectKey = source.objectKey;
    node.sizeBytes = source.sizeBytes;
    node.updatedAt = source.updatedAt;
    return true;
  }

  has(nodeId: string) {
    return this.nodes.has(nodeId);
  }

  private list() {
    return [...this.nodes.values()];
  }

  /** Matches a tab's version of the tree's shape and uploads. */
  structureVersion() {
    return projectMetadataVersion({
      nodes: this.list(),
      sourceVersions: this.sourceVersions(),
      textSource: "live",
    });
  }

  private sourceVersions() {
    return Object.fromEntries(
      this.list()
        .filter((node) => node.kind !== "folder")
        .map((node) => [
          node.id,
          { objectKey: node.objectKey, updatedAt: node.updatedAt },
        ]),
    );
  }

  /** What a build of the saved project reads. */
  async snapshot() {
    const nodes = this.list();
    assertProjectSourcePaths(nodes);
    const paths = projectNodePaths(nodes);
    const files = nodes.filter((node) => node.kind !== "folder");
    const configKey =
      files.find(
        (node) =>
          node.kind === "text" && paths.get(node.id) === CONFIG_FILENAME,
      )?.objectKey ?? null;
    // The compiler reads these instead of querying the project again. Over
    // the limit it queries, and refuses the project with its own message.
    const sources: CompileSource[] | undefined =
      files.length > maxCompileSources
        ? undefined
        : files.flatMap((node) => {
            const path = paths.get(node.id);
            return path
              ? [{ path, key: node.objectKey ?? "", size: node.sizeBytes }]
              : [];
          });
    return {
      configKey,
      sources,
      version: await projectMetadataVersion({
        nodes,
        sourceVersions: this.sourceVersions(),
      }),
    };
  }
}

/** The engine a project without texfolia.toml builds with. */
export const defaultEngine: CachedEngine = {
  configKey: null,
  engine: defaultCompileEngine,
};
