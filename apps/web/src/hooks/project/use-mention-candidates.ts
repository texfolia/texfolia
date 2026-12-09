import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { listMentionCandidates } from "#/lib/mentions/mentions.functions";
import type { MentionCandidate } from "#/lib/mentions/tokens";
import { useProjectFiles } from "#/lib/workspace/project-files-provider";

const emptyCandidates: MentionCandidate[] = [];

/**
 * The people with access to the project, for `@`-mention autocomplete in
 * review comments and the scratchpad. Loaded again when access may change,
 * and not before `enabled`.
 */
export function useMentionCandidates(projectId: string, enabled = true) {
  const files = useProjectFiles();
  const version = useSyncExternalStore(
    files.subscribe,
    () => files.getStatus().commentsVersion,
  );
  const { data = emptyCandidates } = useQuery({
    queryKey: ["mention-candidates", projectId, version],
    enabled,
    queryFn: async () =>
      (await listMentionCandidates({ data: { projectId } })).people,
    placeholderData: (previous) => previous,
  });
  return data;
}
