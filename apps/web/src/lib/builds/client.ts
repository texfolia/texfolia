export function buildsFetcher(
  namespace: Pick<Env["BUILDS"], "getByName">,
): Pick<Fetcher, "fetch"> {
  return {
    fetch: (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const projectId = url.pathname.split("/")[2] ?? "";
      return namespace.getByName(projectId).fetch(url.href, init);
    },
  };
}

export const immutableArtifact = "private, max-age=31536000, immutable";

export const liveUserHeader = "X-Live-User";

async function resolveBuildsFetcher(
  builds?: Pick<Fetcher, "fetch">,
): Promise<Pick<Fetcher, "fetch">> {
  return (
    builds ?? buildsFetcher((await import("cloudflare:workers")).env.BUILDS)
  );
}

async function optionalBuildsFetcher(
  builds?: Pick<Fetcher, "fetch">,
): Promise<Pick<Fetcher, "fetch"> | null> {
  if (builds) return builds;
  try {
    const { env } = await import("cloudflare:workers");
    return env?.BUILDS ? buildsFetcher(env.BUILDS) : null;
  } catch {
    return null;
  }
}

export async function connectBuilds(
  projectId: string,
  userId: string | null,
  builds?: Pick<Fetcher, "fetch">,
) {
  const fetcher = await resolveBuildsFetcher(builds);
  return fetcher.fetch(
    new URL(
      `/projects/${encodeURIComponent(projectId)}/events`,
      "http://builds",
    ),
    {
      headers: {
        Upgrade: "websocket",
        ...(userId === null ? {} : { [liveUserHeader]: userId }),
      },
    },
  );
}

export async function fetchBuilds(
  path: string,
  init?: RequestInit,
  builds?: Pick<Fetcher, "fetch">,
) {
  const fetcher = await resolveBuildsFetcher(builds);
  return fetcher.fetch(new URL(path, "http://builds"), {
    ...init,
    signal: init?.signal ?? AbortSignal.timeout(15_000),
  });
}

async function notifyBuilds(
  projectId: string,
  suffix: string,
  {
    body,
    label,
    errorLog,
    extra,
    optional = true,
    builds,
  }: {
    body?: string;
    label: string;
    errorLog: string;
    extra?: Record<string, unknown>;
    optional?: boolean;
    builds?: Pick<Fetcher, "fetch">;
  },
) {
  const fetcher = optional ? await optionalBuildsFetcher(builds) : builds;
  if (optional && !fetcher) return;
  try {
    const response = await fetchBuilds(
      `/projects/${encodeURIComponent(projectId)}/${suffix}`,
      {
        method: "POST",
        ...(body === undefined
          ? {}
          : { headers: { "Content-Type": "application/json" }, body }),
      },
      fetcher ?? undefined,
    );
    if (!response.ok) throw new Error(`${label} returned ${response.status}`);
  } catch (error) {
    console.error(errorLog, { projectId, ...extra, error });
  }
}

export function invalidateSourceBuild(
  projectId: string,
  builds?: Pick<Fetcher, "fetch">,
) {
  return notifyBuilds(projectId, "changed", {
    body: "{}",
    label: "Build invalidation",
    errorLog: "Source committed but build invalidation failed",
    optional: false,
    builds,
  });
}

export function notifyProjectMetadataChanged(
  projectId: string,
  builds?: Pick<Fetcher, "fetch">,
) {
  return notifyBuilds(projectId, "metadata-changed", {
    label: "Metadata notification",
    errorLog: "Project change committed but metadata notification failed",
    builds,
  });
}

export function notifyProjectCommentChanged(
  projectId: string,
  threadId: string,
  builds?: Pick<Fetcher, "fetch">,
) {
  return notifyBuilds(projectId, "comment-changed", {
    body: JSON.stringify({ threadId }),
    label: "Comment notification",
    errorLog: "Comment change committed but notification failed",
    extra: { threadId },
    builds,
  });
}
