import { mebibyte } from "~/lib/billing/plans";
import {
  encodeSource,
  maxSourceFileBytes,
  sourceFileKind,
} from "~/lib/source-files";

import { childSourcePath, type ProjectNode, projectNodePaths } from "./paths";

type CreateNode = (input: {
  parentId: string;
  name: string;
  kind: "folder" | "text" | "binary";
  content?: string;
}) => Promise<ProjectNode>;

/**
 * Validates and uploads dropped/selected files into `targetParentId`, merging
 * dropped folders into existing ones and rejecting collisions.
 */
export async function uploadProjectFiles({
  create,
  nodes,
  targetParentId,
  dropped,
}: {
  create: CreateNode;
  nodes: readonly ProjectNode[];
  targetParentId: string;
  dropped: readonly { file: File; path: string[] }[];
}): Promise<ProjectNode[]> {
  const paths = projectNodePaths(nodes);
  const children = new Map<string, string>();
  const key = (parent: string, name: string) =>
    JSON.stringify([parent, name.toLowerCase()]);
  for (const node of nodes) {
    if (node.parentId) children.set(key(node.parentId, node.name), node.id);
    if (node.kind !== "folder") paths.delete(node.id);
  }
  const steps: {
    id: string;
    parentId: string;
    name: string;
    file?: File;
  }[] = [];
  for (const { path, file } of dropped) {
    if (file.size > maxSourceFileBytes)
      throw new Error(
        `${path.join("/")} exceeds ${maxSourceFileBytes / mebibyte} MiB. Choose a smaller file.`,
      );
    let parent = targetParentId;
    for (const [index, name] of path.entries()) {
      const last = index === path.length - 1;
      const child = key(parent, name);
      const existing = children.get(child);
      if (existing && paths.has(existing) && !last) {
        parent = existing;
        continue;
      }
      if (existing)
        throw new Error(
          `${path.slice(0, index + 1).join("/")}: A file or folder with this name already exists here.`,
        );
      const sourcePath = childSourcePath(paths.get(parent), name);
      const id = crypto.randomUUID();
      children.set(child, id);
      if (!last) paths.set(id, sourcePath);
      steps.push({
        id,
        parentId: parent,
        name,
        file: last ? file : undefined,
      });
      parent = id;
    }
  }
  const created = new Map<string, ProjectNode>();
  const uploadedFiles: ProjectNode[] = [];
  for (const step of steps) {
    const parentId = created.get(step.parentId)?.id ?? step.parentId;
    const node = await create(
      step.file
        ? {
            parentId,
            name: step.name,
            kind: sourceFileKind(step.file),
            content: encodeSource(
              new Uint8Array(await step.file.arrayBuffer()),
            ),
          }
        : { parentId, name: step.name, kind: "folder" },
    );
    created.set(step.id, node);
    if (step.file) uploadedFiles.push(node);
  }
  return uploadedFiles;
}
