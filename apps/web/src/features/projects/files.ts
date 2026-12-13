import { env } from "cloudflare:workers";
import * as v from "valibot";

import { requireProjectAccess } from "#/features/projects/access";
import {
  createProjectNode,
  indexProjectFileTree,
  renameProjectNode,
} from "#/features/projects/nodes.server";
import { projectNodePaths } from "#/features/projects/paths";
import {
  deleteProjectNode,
  readProjectSource,
} from "#/features/projects/project-source.server";
import {
  createNodeSchema,
  projectIdSchema,
  renameNodeSchema,
} from "#/features/projects/project.schema";
import {
  appendGitignoreLine,
  gitignoreLine,
} from "#/features/projects/tree-actions";
import { writeProjectFiles } from "#/features/projects/write-files.server";
import { loginRedirect, readSession, requestEvent } from "#/lib/auth/session";
import { withBuckets } from "#/lib/storage/buckets";

const changeFileSchema = v.union([
  v.intersect([v.object({ type: v.literal("create") }), createNodeSchema]),
  v.object({ type: v.literal("rename"), ...renameNodeSchema.entries }),
  v.object({
    type: v.literal("delete"),
    ...projectIdSchema.entries,
    nodeId: renameNodeSchema.entries.nodeId,
  }),
  v.object({
    type: v.literal("ignore"),
    ...projectIdSchema.entries,
    nodeId: renameNodeSchema.entries.nodeId,
  }),
]);

export type FileChange = v.InferInput<typeof changeFileSchema>;

export async function changeFile(input: FileChange) {
  "use server";
  const data = v.parse(changeFileSchema, input);
  const event = requestEvent();
  const session = await (event.locals.session ??= readSession(event));
  if (!session) throw loginRedirect(`/project/${data.projectId}`);
  const { db } = event.locals.web;
  const userId = session.user.id;
  switch (data.type) {
    case "create":
      return createProjectNode({
        db,
        ownerId: userId,
        data,
        bucket: withBuckets(env).SOURCES,
      });
    case "rename":
      await renameProjectNode({ db, userId, data });
      break;
    case "delete":
      await deleteProjectNode({
        db,
        userId,
        projectId: data.projectId,
        nodeId: data.nodeId,
        collaboration: env.COLLABORATION,
      });
      break;
    case "ignore":
      await requireProjectAccess({
        tx: db,
        projectId: data.projectId,
        userId,
        access: "write",
      });
      await ignoreProjectNode({
        db,
        userId,
        userName: session.user.name,
        projectId: data.projectId,
        nodeId: data.nodeId,
      });
  }
}

// Adds a node to the project's top-level .gitignore, creating the file if needed.
async function ignoreProjectNode({
  db,
  userId,
  userName,
  projectId,
  nodeId,
}: {
  db: Parameters<typeof readProjectSource>[0]["db"];
  userId: string;
  userName: string;
  projectId: string;
  nodeId: string;
}) {
  const nodes = await db.query.projectNode.findMany({
    where: { projectId, deletedAt: { isNull: true } },
  });
  const node = nodes.find((entry) => entry.id === nodeId);
  const path = projectNodePaths(nodes).get(nodeId);
  if (!node?.parentId || !path) throw new Error("File not found");
  const existing = indexProjectFileTree(nodes).byPath.get(".gitignore");
  if (existing?.kind === "folder")
    throw new Error(".gitignore is a folder, not a file.");
  const content = existing
    ? new TextDecoder().decode(
        await readProjectSource({
          db,
          bucket: withBuckets(env).SOURCES,
          userId,
          projectId,
          nodeId: existing.id,
        }),
      )
    : "";
  const next = appendGitignoreLine(content, gitignoreLine(path, node.kind));
  if (next === null) return;
  await writeProjectFiles({
    db,
    env: withBuckets(env),
    projectId,
    userId,
    agentName: userName,
    files: [
      {
        path: ".gitignore",
        kind: "text",
        bytes: new TextEncoder().encode(next),
      },
    ],
  });
}
