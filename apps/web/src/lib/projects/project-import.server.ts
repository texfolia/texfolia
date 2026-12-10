import type { Db } from "@texfolia/db";
import { member, project, projectNode, user } from "@texfolia/db/schema";
import { findStarter } from "@texfolia/templates";
import { and, eq } from "drizzle-orm";
import * as v from "valibot";

import { projectPlan } from "#/lib/billing/entitlements";
import { trackStorageChange } from "#/lib/billing/prepaid.server";
import {
  createProjectFromTemplateSchema,
  importProjectFilesSchema,
} from "#/lib/projects/project.schema";
import { decodeSource, encodeSource } from "#/lib/storage";
import {
  checkProjectFileCount,
  checkSourceFileSize,
  checkSourceProjectSize,
  commitSources,
  prepareSource,
  type SourceBucket,
} from "#/lib/storage/server";

import { availableProjectName } from "./access";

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
  return createProjectFromFiles({ db, bucket, owner: { ownerId }, ...data });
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
  return createProjectFromFiles({
    db,
    bucket,
    owner: { ownerId },
    name: data.name,
    files: starterFiles(data.templateId),
  });
}

/** A built-in starter's files, with base64 content as `importProjectFiles` takes it. */
export function starterFiles(templateId: string) {
  const starter = findStarter(templateId);
  if (!starter) throw new Error("That template no longer exists.");
  const encoder = new TextEncoder();
  return starter.files.map((file) => ({
    path: file.path,
    kind: file.kind,
    content:
      file.kind === "text"
        ? encodeSource(encoder.encode(file.content))
        : file.content,
  }));
}

/** Who owns a new project: a person, or an organization one of its members creates it in. */
export type NewProjectOwner =
  | { ownerId: string }
  | { organizationId: string; memberId: string };

/**
 * Creates a project holding `files`, checked against the owner's plan limits.
 * With `uniqueName`, a name the owner already uses gets a " (2)" suffix
 * instead of failing.
 */
export async function createProjectFromFiles({
  db,
  bucket,
  owner,
  name,
  files,
  uniqueName = false,
}: {
  db: Db;
  bucket: SourceBucket;
  owner: NewProjectOwner;
  name: string;
  files: v.InferOutput<typeof importProjectFilesSchema>["files"];
  uniqueName?: boolean;
}) {
  const paths = new Map<string, "folder" | "text" | "binary">();
  const plan = await projectPlan(
    db,
    "ownerId" in owner
      ? { ownerId: owner.ownerId, organizationId: null }
      : { ownerId: null, organizationId: owner.organizationId },
  );
  checkProjectFileCount(files.length);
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
      let projectName = name;
      if ("ownerId" in owner) {
        // Every name allocation locks the owner's row first.
        if (uniqueName) {
          await tx
            .select({ id: user.id })
            .from(user)
            .where(eq(user.id, owner.ownerId))
            .for("update");
          projectName = await availableProjectName(tx, owner, name);
        }
        await tx
          .insert(project)
          .values({ id: projectId, ownerId: owner.ownerId, name: projectName });
      } else {
        const [membership] = await tx
          .select({ id: member.id })
          .from(member)
          .where(
            and(
              eq(member.organizationId, owner.organizationId),
              eq(member.userId, owner.memberId),
            ),
          )
          .for("share");
        if (!membership)
          throw new Error("You aren't a member of that organization.");
        if (uniqueName)
          projectName = await availableProjectName(
            tx,
            { organizationId: owner.organizationId },
            name,
          );
        await tx.insert(project).values({
          id: projectId,
          organizationId: owner.organizationId,
          name: projectName,
        });
      }
      await trackStorageChange(
        tx,
        "ownerId" in owner
          ? { referenceId: owner.ownerId, organization: false }
          : { referenceId: owner.organizationId, organization: true },
      );
      await tx.insert(projectNode).values(nodes);
      return { id: projectId, name: projectName };
    },
  });
}
