import { useEffect, useMemo, useState } from "react";

import { debounce } from "#/lib/workspace/debounce";
import { draftSources, type FileDrafts } from "#/lib/workspace/file-drafts";

const followDelayMs = 150;

/**
 * The project's live text, read again once edits pause. Nothing is read or
 * followed while `active` is false.
 */
export function useDraftSources(
  drafts: FileDrafts,
  paths: ReadonlyMap<string, string>,
  active: boolean,
) {
  const [revision, setRevision] = useState(drafts.getRevision);
  useEffect(() => {
    if (!active) return;
    const follow = () => setRevision(drafts.getRevision());
    const debounced = debounce(follow, followDelayMs);
    const unsubscribe = drafts.subscribe(debounced.schedule);
    follow();
    return () => {
      unsubscribe();
      debounced.cancel();
    };
  }, [drafts, active]);
  return useMemo(
    () => (active ? draftSources(paths, drafts) : []),
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `drafts` is mutable; a revision is a change to it.
    [drafts, paths, active, revision],
  );
}
