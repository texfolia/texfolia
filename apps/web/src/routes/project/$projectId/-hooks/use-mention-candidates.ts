import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { listMentionCandidates } from "#/lib/mentions/mentions.functions";
import type { MentionCandidate } from "#/lib/mentions/tokens";
import { useProjectFiles } from "#/providers/project-files-provider";

const emptyCandidates: MentionCandidate[] = [];

/**
 * The people with access to the project, for `@`-mention autocomplete in
 * review comments and the scratchpad. Loaded again when access may change.
 */
export function useMentionCandidates(projectId: string) {
  const files = useProjectFiles();
  const version = useSyncExternalStore(
    files.subscribe,
    () => files.getStatus().commentsVersion,
  );
  const { data = emptyCandidates } = useQuery({
    queryKey: ["mention-candidates", projectId, version],
    queryFn: async () =>
      (await listMentionCandidates({ data: { projectId } })).people,
    placeholderData: (previous) => previous,
  });
  return data;
}
