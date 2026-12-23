import type { ReviewItem } from "#lib/components/project/review-panel.svelte";
import type { SourceAnnotationResolver } from "#lib/editor/source-annotations.ts";
import { resolveAnchor } from "#lib/review/anchor.ts";

export function reviewAnnotations(
  threads: readonly ReviewItem[],
  nodeId: string,
  selectedId: string | null,
): SourceAnnotationResolver | null {
  const open = threads.filter(
    (thread) =>
      thread.nodeId === nodeId &&
      thread.status === "open" &&
      thread.fromOffset != null &&
      thread.toOffset != null,
  );
  if (!open.length) return null;
  return (source) =>
    open.flatMap((thread) => {
      const range = resolveAnchor(source, thread);
      if (!range) return [];
      return [
        {
          id: thread.id,
          kind: thread.kind,
          from: range.from,
          to: range.to,
          selected: thread.id === selectedId,
          replacement: thread.replacement ?? undefined,
        },
      ];
    });
}
