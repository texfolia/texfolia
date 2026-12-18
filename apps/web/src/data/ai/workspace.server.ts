import { CONFIG_FILENAME } from "@texfolia/latex";

import { liveNodes } from "~/data/projects/metadata.server";
import { savedProjectSettings } from "~/data/projects/project-config.server";
import type { Db } from "~/db";
import { projectMainFile } from "~/lib/projects/main-file";
import { projectNodePaths, projectPaths } from "~/lib/projects/paths";

export const maxEditBytes = 64 * 1024;

export async function readWorkspaceSource(
  bucket: Env["SOURCES"],
  objectKey: string | null,
) {
  const object = objectKey ? await bucket.get(objectKey) : null;
  return object ? object.text() : null;
}

export function workspaceFiles({
  db,
  env,
  projectId,
  signal,
}: {
  db: Db;
  env: Pick<Env, "SOURCES">;
  projectId: string;
  signal: AbortSignal;
}) {
  async function files() {
    signal.throwIfAborted();
    const [project, nodes] = await Promise.all([
      db.query.project.findFirst({
        columns: { id: true },
        where: { id: projectId, deletedAt: { isNull: true } },
      }),
      liveNodes(db, projectId),
    ]);
    if (!project) throw new Error("Project not found");
    const paths = projectPaths(nodes);
    const configNode = nodes.find(
      (node) => node.kind === "text" && paths.get(node.id) === CONFIG_FILENAME,
    );
    const settings = await savedProjectSettings(
      env.SOURCES,
      configNode?.objectKey,
    );
    return {
      main: projectMainFile(paths, settings.mainFile)?.path,
      nodes: nodes.flatMap((node) => {
        const path = paths.get(node.id);
        return path ? [{ ...node, path }] : [];
      }),
    };
  }
  /** Every live node, folders included, with paths keyed by node ID. */
  async function tree() {
    signal.throwIfAborted();
    const nodes = await liveNodes(db, projectId);
    return { nodes, paths: projectNodePaths(nodes) };
  }
  function findPath(
    { nodes, paths }: Awaited<ReturnType<typeof tree>>,
    path: string,
  ) {
    const node = nodes.find((n) => n.parentId && paths.get(n.id) === path);
    if (!node) throw new Error("File or folder not found");
    return node;
  }
  async function readFile(path: string) {
    signal.throwIfAborted();
    const nodes = await liveNodes(db, projectId);
    const paths = projectPaths(nodes);
    const node = nodes.find(
      (n) => paths.get(n.id) === path && n.kind === "text",
    );
    if (!node) throw new Error("Text file not found");
    if (node.sizeBytes > BigInt(maxEditBytes))
      throw new Error("File exceeds the agent's 64 KiB read limit");
    const content = await readWorkspaceSource(env.SOURCES, node.objectKey);
    if (node.objectKey && content === null)
      throw new Error("Saved source is missing");
    return { node, content: content ?? "" };
  }
  return { files, tree, findPath, readFile };
}
