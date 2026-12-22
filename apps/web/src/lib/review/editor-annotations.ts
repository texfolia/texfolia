import type { ReviewItem } from "#lib/components/project/review-panel.svelte";
import type { SourceAnnotationResolver } from "#lib/editor/source-annotations.ts";
import { anchorFromQuote, resolveAnchor } from "#lib/review/anchor.ts";

export function reviewAnnotations(
  threads: readonly ReviewItem[],
  nodeId: string,
  selectedId: string | null,
): SourceAnnotationResolver | null {
  const open = threads.filter(
    (thread) =>
      thread.nodeId === nodeId && thread.status === "open" && thread.quote,
  );
  if (!open.length) return null;
  return (source) =>
    open.flatMap((thread) => {
      const legacy =
        thread.fromOffset == null && thread.quote
          ? anchorFromQuote(source, thread.quote, thread.startLine)
          : null;
      const range = legacy?.ok
        ? { from: legacy.anchor.fromOffset, to: legacy.anchor.toOffset }
        : resolveAnchor(source, thread);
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
