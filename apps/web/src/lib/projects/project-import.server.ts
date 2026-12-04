import type { Db } from "@texfolia/db";
import { project, projectNode } from "@texfolia/db/schema";
import { findStarter } from "@texfolia/templates";
import * as v from "valibot";

import { projectPlan } from "#/lib/billing/entitlements";
import {
  createProjectFromTemplateSchema,
  importProjectFilesSchema,
} from "#/lib/projects/project.schema";
import { decodeSource, encodeSource } from "#/lib/storage";
import {
  checkSourceFileSize,
  checkSourceProjectSize,
  commitSources,
  prepareSource,
  type SourceBucket,
} from "#/lib/storage/server";

export async function importProjectFiles({
  db,
  bucket,
  ownerId,
  data,
}: {
  db: Db;
  bucket: SourceBucket;
  ownerId: string;
  data: v.InferOutput<typeof importProjectFilesSchema>;
}) {
  data = v.parse(importProjectFilesSchema, data);
  return createProjectFromFiles({ db, bucket, ownerId, ...data });
}

/**
 * Creates a project with its own copy of a built-in starter's files, so
 * editing it changes neither the starter nor other projects.
 */
export async function createProjectFromTemplate({
  db,
  bucket,
  ownerId,
  data,
}: {
  db: Db;
  bucket: SourceBucket;
  ownerId: string;
  data: v.InferOutput<typeof createProjectFromTemplateSchema>;
}) {
  data = v.parse(createProjectFromTemplateSchema, data);
  const starter = findStarter(data.templateId);
  if (!starter) throw new Error("That template no longer exists.");
  const encoder = new TextEncoder();
  return createProjectFromFiles({
    db,
    bucket,
    ownerId,
    name: data.name,
    files: starter.files.map((file) => ({
      path: file.path,
      kind: file.kind,
      content:
        file.kind === "text"
          ? encodeSource(encoder.encode(file.content))
          : file.content,
    })),
  });
}

async function createProjectFromFiles({
  db,
  bucket,
  ownerId,
  name,
  files,
}: {
  db: Db;
  bucket: SourceBucket;
  ownerId: string;
  name: string;
  files: v.InferOutput<typeof importProjectFilesSchema>["files"];
}) {
  const paths = new Map<string, "folder" | "text" | "binary">();
  const plan = await projectPlan(db, { ownerId, organizationId: null });
  let total = 0n;
  for (const file of files) {
    const bytes = decodeSource(file.content);
    const size = BigInt(bytes.byteLength);
    checkSourceFileSize(plan, size);
    total += size;
    checkSourceProjectSize(plan, total);
    if (file.kind === "text")
      new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const parts = file.path.split("/");
    for (let depth = 1; depth < parts.length; depth++) {
      const path = parts.slice(0, depth).join("/").toLowerCase();
      if (paths.has(path) && paths.get(path) !== "folder")
        throw new Error(`File and folder conflict: ${file.path}`);
      paths.set(path, "folder");
    }
    const key = file.path.toLowerCase();
    if (paths.has(key)) throw new Error(`Duplicate path: ${file.path}`);
    paths.set(key, file.kind);
  }
  const projectId = crypto.randomUUID();
  const rootId = crypto.randomUUID();
  const nodes: (typeof projectNode.$inferInsert)[] = [
    {
      id: rootId,
      projectId,
      name,
      kind: "folder",
      sizeBytes: 0n,
    },
  ];
  const folders = new Map<string, string>([["", rootId]]);
  const uploads = [];
  for (const file of files) {
    const parts = file.path.split("/");
    let parentId: string = rootId;
    for (const [index, folderName] of parts.slice(0, -1).entries()) {
      const path = parts
        .slice(0, index + 1)
        .join("/")
        .toLowerCase();
      let id = folders.get(path);
      if (!id) {
        id = crypto.randomUUID();
        nodes.push({
          id,
          projectId,
          parentId,
          name: folderName,
          kind: "folder",
          sizeBytes: 0n,
        });
        folders.set(path, id);
      }
      parentId = id;
    }
    const upload = await prepareSource(projectId, file);
    uploads.push(upload);
    nodes.push({
      projectId,
      parentId,
      name: file.path.slice(file.path.lastIndexOf("/") + 1),
      kind: file.kind,
      objectKey: upload.objectKey,
      sizeBytes: upload.sizeBytes,
    });
  }
  return commitSources({
    db,
    bucket,
    projectId,
    uploads,
    run: async (tx) => {
      await tx.insert(project).values({ id: projectId, ownerId, name });
      await tx.insert(projectNode).values(nodes);
      return { id: projectId };
    },
  });
}
