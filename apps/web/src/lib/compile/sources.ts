import type { Db } from "@texfolia/db";

import { projectMetadataVersion } from "#/lib/projects/metadata";
import { readProjectMetadata } from "#/lib/projects/metadata.server";
import { assertProjectSourcePaths } from "#/lib/projects/paths";

type CompileTransaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** The saved sources' version, which changes with every save. */
export async function compileMetadataVersion({
  tx,
  projectId,
  userId,
}: {
  tx: CompileTransaction;
  projectId: string;
  userId: string;
}) {
  const metadata = await readProjectMetadata({ tx, projectId, userId });
  assertProjectSourcePaths(metadata.nodes);
  return projectMetadataVersion(metadata);
}

export function sourcesCurrent({
  db,
  version,
  ...request
}: {
  db: Db;
  projectId: string;
  userId: string;
  version: string;
}) {
  return db.transaction(
    async (tx) =>
      (await compileMetadataVersion({ tx, ...request })) === version,
  );
}
