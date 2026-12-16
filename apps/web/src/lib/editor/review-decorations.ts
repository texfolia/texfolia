import {
  type Extension,
  type Range,
  StateEffect,
  StateField,
} from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";

import { resolveReviewHighlights } from "~/lib/comments/anchor";
import type { ProjectCommentThreadItem } from "~/lib/comments/schema";

import reviewStyles from "~/styles/review.module.css";

export type ReviewDecorationsState = {
  threads: readonly ProjectCommentThreadItem[];
  selectedId: string | null;
};

export const setReviewThreadsEffect =
  StateEffect.define<ReviewDecorationsState>();

function buildDecorations(
  docText: string,
  threads: readonly ProjectCommentThreadItem[],
  selectedId: string | null,
): DecorationSet {
  const highlights = resolveReviewHighlights(docText, threads, selectedId);
  const ranges: Range<Decoration>[] = highlights.map(
    ({ thread, from, to, selected }) => {
      const classes = [
        thread.kind === "suggestion"
          ? reviewStyles.suggestion
          : reviewStyles.comment,
        ...(selected ? [reviewStyles.selected] : []),
      ]
        .filter(Boolean)
        .join(" ");
      return Decoration.mark({
        class: classes,
        attributes: { "data-review-thread": thread.id },
      }).range(from, to);
    },
  );
  return Decoration.set(ranges, true);
}

const reviewDataField = StateField.define<ReviewDecorationsState>({
  create: () => ({ threads: [], selectedId: null }),
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setReviewThreadsEffect)) return effect.value;
    }
    return value;
  },
});

const reviewDecorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, tr) {
    let changed = tr.docChanged;
    for (const effect of tr.effects) {
      if (effect.is(setReviewThreadsEffect)) changed = true;
    }
    if (!changed) return decorations;
    const data = tr.state.field(reviewDataField);
    if (data.threads.length === 0) return Decoration.none;
    return buildDecorations(
      tr.state.doc.toString(),
      data.threads,
      data.selectedId,
    );
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function reviewDecorationsExtension(options?: {
  onSelect?: (threadId: string) => void;
}): Extension {
  const handlers = options?.onSelect
    ? [
        EditorView.domEventHandlers({
          mousedown(event) {
            const target = event.target as HTMLElement | null;
            const mark = target?.closest<HTMLElement>("[data-review-thread]");
            const threadId = mark?.dataset.reviewThread;
            if (threadId) options.onSelect?.(threadId);
            return false;
          },
        }),
      ]
    : [];
  return [reviewDataField, reviewDecorationsField, ...handlers];
}
