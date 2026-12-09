import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";

import { stopDocumentCaching } from "#/lib/collaboration/cache";
import { getGitBranch } from "#/lib/git/git.functions";

/** Clearing the project's cached layout in another tab signs out here. */
export function useExitWhenStorageCleared(keys: string[]) {
  const watched = keys.join("\n");
  useEffect(() => {
    const keys = new Set(watched.split("\n"));
    const cleared = (event: StorageEvent) => {
      if (
        event.storageArea !== localStorage ||
        event.newValue !== null ||
        !event.key ||
        !keys.has(event.key)
      )
        return;
      stopDocumentCaching();
      window.location.replace("/");
    };
    window.addEventListener("storage", cleared);
    return () => window.removeEventListener("storage", cleared);
  }, [watched]);
}

export type GitBranchState =
  | { kind: "branch"; name: string | null }
  | { kind: "unavailable"; message: string };

const branch = (name: string | null): GitBranchState => ({
  kind: "branch",
  name,
});
const noBranch = branch(null);

/** The status bar's branch; a failed lookup or Git panel load marks Git unavailable. */
export function useGitBranch(
  projectId: string,
  {
    initialBranch,
    initialGitVersion,
    gitVersion,
  }: {
    initialBranch: string | null;
    initialGitVersion: string;
    gitVersion: string;
  },
) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(
    () => ["git-branch", projectId, gitVersion],
    [projectId, gitVersion],
  );
  const unavailable = useCallback(
    (error: unknown): GitBranchState => {
      console.error("Git status unavailable", { projectId, error });
      return {
        kind: "unavailable",
        message:
          error instanceof Error && error.message
            ? error.message
            : "Could not load git.",
      };
    },
    [projectId],
  );
  const matchesInitial = gitVersion === initialGitVersion;
  const { data: state = matchesInitial ? branch(initialBranch) : noBranch } =
    useQuery({
      queryKey,
      enabled: Boolean(gitVersion) && !matchesInitial,
      initialData: matchesInitial ? branch(initialBranch) : undefined,
      queryFn: (): Promise<GitBranchState> =>
        getGitBranch({ data: { projectId } }).then(branch, unavailable),
    });
  const reportBranch = useCallback(
    (name: string | null) => queryClient.setQueryData(queryKey, branch(name)),
    [queryClient, queryKey],
  );
  const reportFailure = useCallback(
    (error: unknown) => queryClient.setQueryData(queryKey, unavailable(error)),
    [queryClient, queryKey, unavailable],
  );
  return { state: gitVersion ? state : noBranch, reportBranch, reportFailure };
}
