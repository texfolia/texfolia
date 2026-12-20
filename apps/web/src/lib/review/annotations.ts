import type {
  SourceAnnotation,
  SourceAnnotationKind,
} from "#lib/editor/source-annotations.ts";

import { resolveAnchor, type StoredAnchor } from "./anchor";

export type AnnotatableReviewItem = StoredAnchor & {
  id: string;
  kind: SourceAnnotationKind;
  status: "open" | "resolved" | "accepted" | "rejected";
  suggestedText?: string | null;
};

/**
 * Projects open anchored review items (comments and suggestions) into the
 * narrow `SourceAnnotation` format consumed by both source and visual editors.
 */
export function resolveReviewAnnotations(
  text: string,
  items: readonly AnnotatableReviewItem[],
  selectedId: string | null,
): SourceAnnotation[] {
  const annotations: SourceAnnotation[] = [];
  for (const item of items) {
    if (item.status !== "open" || !item.quote) continue;
    const resolved = resolveAnchor(text, item);
    if (!resolved || resolved.from >= resolved.to) continue;
    annotations.push({
      id: item.id,
      kind: item.kind,
      from: resolved.from,
      to: resolved.to,
      selected: item.id === selectedId,
      ...(item.kind === "suggestion" && item.suggestedText !== null
        ? { replacement: item.suggestedText ?? undefined }
        : {}),
    });
  }
  annotations.sort((a, b) => a.from - b.from || a.to - b.to);
  return annotations;
}
