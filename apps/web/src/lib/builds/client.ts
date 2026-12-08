type BuildsNamespace = Pick<Env["BUILDS"], "getByName">;

export const immutableArtifact = "private, max-age=31536000, immutable";

export const liveUserHeader = "X-Live-User";

export async function buildsFor(
  projectId: string,
  namespace?: BuildsNamespace,
) {
  const builds = namespace ?? (await import("cloudflare:workers")).env?.BUILDS;
  if (!builds) throw new Error("Project coordinator unavailable");
  return builds.getByName(projectId);
}

export async function connectBuilds(projectId: string, userId: string | null) {
  return (await buildsFor(projectId)).fetch(
    `http://builds/projects/${projectId}/events`,
    {
      headers: {
        Upgrade: "websocket",
        ...(userId === null ? {} : { [liveUserHeader]: userId }),
      },
    },
  );
}

export async function previewBuild(
  projectId: string,
  id: string,
  userId: string,
  signal: AbortSignal,
) {
  return (await buildsFor(projectId)).fetch(
    `http://builds/projects/${projectId}/jobs/${id}/pdf`,
    { headers: { [liveUserHeader]: userId }, signal },
  );
}

export async function invalidateSourceBuild(
  projectId: string,
  namespace?: BuildsNamespace,
) {
  try {
    await (await buildsFor(projectId, namespace)).changed(projectId);
  } catch (error) {
    console.error("Source committed but build invalidation failed", {
      projectId,
      error,
    });
  }
}

async function optionalBuilds(projectId: string, namespace?: BuildsNamespace) {
  return buildsFor(projectId, namespace).catch(() => null);
}

export type MetadataSourceUpdate = {
  nodeId: string;
  objectKey: string | null;
  updatedAt: number;
  // Sent by the room, which just wrote it, so builds need not read it.
  sizeBytes?: number;
};

export async function notifyProjectMetadataChanged(
  projectId: string,
  namespace?: BuildsNamespace,
  source?: MetadataSourceUpdate,
) {
  try {
    await (
      await optionalBuilds(projectId, namespace)
    )?.notifyMetadata(projectId, undefined, source);
  } catch (error) {
    console.error("Project change committed but metadata notification failed", {
      projectId,
      error,
    });
  }
}

export async function notifyProjectCommentChanged(
  projectId: string,
  threadId: string,
) {
  try {
    await (await optionalBuilds(projectId))?.notifyComment(projectId, threadId);
  } catch (error) {
    console.error("Comment change committed but notification failed", {
      projectId,
      threadId,
      error,
    });
  }
}

/** The version of the project's metadata events its sockets would be sent. */
export async function metadataEventsVersion(projectId: string) {
  return (await buildsFor(projectId)).metadataEventsVersion();
}

/** The metadata event version and latest build snapshot for opening a workspace. */
export async function projectOpenState(projectId: string) {
  return (await buildsFor(projectId)).openState(projectId);
}
