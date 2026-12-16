import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

import { resolveReviewHighlights } from "~/lib/comments/anchor";
import type { ProjectCommentThreadItem } from "~/lib/comments/schema";

import type { SourceBinding } from "./binding";

import reviewStyles from "~/styles/review.module.css";

export type RichTextReviewState = {
  threads: readonly ProjectCommentThreadItem[];
  selectedId: string | null;
};

export const reviewHighlightsPluginKey = new PluginKey<DecorationSet>(
  "texfoliaReviewHighlights",
);

const reviewMetaKey = "texfolia/reviewHighlights";

/** Dispatches updated review threads/selection to a TipTap editor. */
export function setRichTextReviewHighlights(
  tr: Transaction,
  state: RichTextReviewState,
) {
  return tr.setMeta(reviewMetaKey, state);
}

/**
 * TipTap extension that renders inline review comment and suggestion highlights
 * from the canonical source text using `SourceBinding` (single source of truth
 * shared with CodeMirror).
 */
export const ReviewHighlights = Extension.create<{
  getBinding: () => SourceBinding | undefined;
  getSourceText: () => string;
  onSelect?: (threadId: string) => void;
}>({
  name: "reviewHighlights",
  addOptions: () => ({
    getBinding: () => undefined,
    getSourceText: () => "",
    onSelect: undefined,
  }),
  addProseMirrorPlugins() {
    const { getBinding, getSourceText, onSelect } = this.options;
    let latest: RichTextReviewState = { threads: [], selectedId: null };

    function compute(doc: Parameters<typeof DecorationSet.create>[0]) {
      const binding = getBinding();
      if (!binding || latest.threads.length === 0) return DecorationSet.empty;
      const source = getSourceText();
      const highlights = resolveReviewHighlights(
        source,
        latest.threads,
        latest.selectedId,
      );
      const decorations: Decoration[] = [];
      for (const { thread, from, to, selected } of highlights) {
        const pmFrom = binding.toPosition(from);
        const pmTo = binding.toPosition(to);
        if (pmFrom >= pmTo || pmTo > doc.content.size) continue;
        const classes = [
          thread.kind === "suggestion"
            ? reviewStyles.suggestion
            : reviewStyles.comment,
          ...(selected ? [reviewStyles.selected] : []),
        ]
          .filter(Boolean)
          .join(" ");
        decorations.push(
          Decoration.inline(pmFrom, pmTo, {
            class: classes,
            "data-review-thread": thread.id,
          }),
        );
      }
      return DecorationSet.create(doc, decorations);
    }

    return [
      new Plugin<DecorationSet>({
        key: reviewHighlightsPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, prev) {
            const next = tr.getMeta(reviewMetaKey) as
              | RichTextReviewState
              | undefined;
            if (next) {
              latest = next;
              return compute(tr.doc);
            }
            if (tr.docChanged) return compute(tr.doc);
            return prev;
          },
        },
        props: {
          decorations(state) {
            return reviewHighlightsPluginKey.getState(state);
          },
          handleClick(_view, _pos, event) {
            if (!onSelect) return false;
            const target = event.target as HTMLElement | null;
            const mark = target?.closest<HTMLElement>("[data-review-thread]");
            const threadId = mark?.dataset.reviewThread;
            if (threadId) onSelect(threadId);
            return false;
          },
        },
      }),
    ];
  },
});
