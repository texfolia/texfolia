import * as v from "valibot";

import { hashSource } from "~/lib/storage";

export const projectMetadataSchema = v.object({
  nodes: v.array(
    v.object({
      id: v.pipe(v.string(), v.uuid()),
      projectId: v.pipe(v.string(), v.uuid()),
      parentId: v.nullable(v.pipe(v.string(), v.uuid())),
      name: v.string(),
      kind: v.picklist(["folder", "text", "binary"]),
    }),
  ),
  sourceVersions: v.record(
    v.string(),
    v.object({ objectKey: v.nullable(v.string()), updatedAt: v.number() }),
  ),
  canWrite: v.boolean(),
  canComment: v.optional(v.boolean()),
  // Changes whenever the project's review comments change. Absent for
  // share-link guests.
  commentsVersion: v.optional(v.string()),
  // Changes whenever the project's linked Git repository changes. Absent for
  // share-link guests.
  gitVersion: v.optional(v.string()),
  gitBranch: v.optional(v.nullable(v.string())),
});
export type ProjectMetadata = v.InferOutput<typeof projectMetadataSchema>;

/** Changes with the metadata, whatever order its files are listed in. */
// Lists fields explicitly, so the browser's parsed copy hashes like the
// server's rows whatever order their keys were written in. The workspace
// recomputes it after a pushed save to keep its entity tag current.
export function projectMetadataHash({
  nodes,
  sourceVersions,
  canWrite,
  canComment,
  commentsVersion,
  gitVersion,
  gitBranch,
}: ProjectMetadata) {
  const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return hashSource(
    new TextEncoder().encode(
      JSON.stringify([
        [...nodes]
          .sort((a, b) => byId(a.id, b.id))
          .map(({ id, projectId, parentId, name, kind }) => [
            id,
            projectId,
            parentId,
            name,
            kind,
          ]),
        Object.entries(sourceVersions)
          .sort(([a], [b]) => byId(a, b))
          .map(([id, { objectKey, updatedAt }]) => [id, objectKey, updatedAt]),
        [
          canWrite,
          canComment ?? null,
          commentsVersion ?? null,
          gitVersion ?? null,
          gitBranch ?? null,
        ],
      ]),
    ),
  );
}

export function projectSourcesFingerprint({
  nodes,
  sourceVersions,
  textSource = "saved",
}: {
  nodes: readonly ProjectMetadata["nodes"][number][];
  sourceVersions: Readonly<Record<string, { objectKey: string | null }>>;
  textSource?: "saved" | "live";
}) {
  return JSON.stringify(
    [...nodes]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(({ id, parentId, name, kind }) => [
        id,
        parentId,
        name,
        kind,
        kind === "folder" || (kind === "text" && textSource === "live")
          ? null
          : (sourceVersions[id]?.objectKey ?? null),
      ]),
  );
}

export function projectMetadataVersion(
  options: Pick<ProjectMetadata, "nodes" | "sourceVersions"> & {
    textSource?: "saved" | "live";
  },
) {
  return hashSource(
    new TextEncoder().encode(projectSourcesFingerprint(options)),
  );
}
