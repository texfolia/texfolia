import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

import type { SourceAnnotationResolver } from "#lib/editor/source-annotations.ts";

import { type SourceBinding, sourceSyncMeta } from "./binding";
import { SourceMap } from "./source-map";

import reviewStyles from "#lib/components/editor/review-annotations.module.css";

export const sourceAnnotationsPluginKey = new PluginKey<DecorationSet>(
  "texfoliaSourceAnnotations",
);

const annotationsMetaKey = "texfolia/sourceAnnotations";

/** Dispatches an updated annotation resolver to a TipTap editor. */
export function setSourceAnnotations(
  tr: Transaction,
  resolve: SourceAnnotationResolver | null,
) {
  return tr.setMeta(annotationsMetaKey, { resolve });
}

/**
 * TipTap extension that renders inline highlights and optional suggestion
 * replacement previews from source offsets via `SourceBinding`.
 *
 * The extension stays agnostic to comment and suggestion workflows: callers
 * supply pre-resolved annotations through `setSourceAnnotations`.
 */
export const SourceAnnotations = Extension.create<{
  getBinding: () => SourceBinding | undefined;
  getSourceText: () => string;
  onSelect?: (id: string) => void;
}>({
  name: "sourceAnnotations",
  addOptions: () => ({
    getBinding: () => undefined,
    getSourceText: () => "",
    onSelect: undefined,
  }),
  addProseMirrorPlugins() {
    const { getBinding, getSourceText, onSelect } = this.options;
    let latestResolver: SourceAnnotationResolver | null = null;

    function compute(
      doc: Parameters<typeof DecorationSet.create>[0],
      synced = false,
    ) {
      const binding = getBinding();
      if (!binding || !latestResolver) return DecorationSet.empty;
      const source = getSourceText();
      const annotations = latestResolver(source);
      if (annotations.length === 0) return DecorationSet.empty;

      const map = synced ? new SourceMap() : null;
      if (map) binding.format.serialize(doc, map);
      const toPosition = (offset: number) =>
        map ? map.toPosition(offset) : binding.toPosition(offset);
      const decorations: Decoration[] = [];
      for (const annotation of annotations) {
        const pmFrom = toPosition(annotation.from);
        const pmTo = toPosition(annotation.to);
        if (pmFrom >= pmTo || pmTo > doc.content.size) continue;
        const classes = [
          annotation.kind === "suggestion"
            ? reviewStyles.suggestion
            : reviewStyles.comment,
          ...(annotation.selected ? [reviewStyles.selected] : []),
        ]
          .filter(Boolean)
          .join(" ");
        decorations.push(
          Decoration.inline(pmFrom, pmTo, {
            class: classes,
            "data-annotation-id": annotation.id,
            "data-annotation-kind": annotation.kind,
          }),
        );
        if (
          annotation.kind === "suggestion" &&
          annotation.selected &&
          annotation.replacement !== undefined
        ) {
          const replacement = annotation.replacement;
          const id = annotation.id;
          decorations.push(
            Decoration.widget(
              pmTo,
              () => {
                const span = document.createElement("span");
                span.className = reviewStyles.replacement ?? "";
                span.contentEditable = "false";
                span.dataset.annotationId = id;
                span.dataset.annotationKind = "suggestion";
                span.textContent =
                  replacement.length > 0 ? replacement : "(delete)";
                return span;
              },
              { side: 1, key: `suggestion-preview:${id}` },
            ),
          );
        }
      }
      return DecorationSet.create(doc, decorations);
    }

    return [
      new Plugin<DecorationSet>({
        key: sourceAnnotationsPluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, prev) {
            const meta = tr.getMeta(annotationsMetaKey) as
              { resolve: SourceAnnotationResolver | null } | undefined;
            if (meta) {
              latestResolver = meta.resolve;
              return compute(tr.doc);
            }
            if (tr.docChanged) {
              return tr.getMeta(sourceSyncMeta)
                ? compute(tr.doc, true)
                : prev.map(tr.mapping, tr.doc);
            }
            return prev;
          },
        },
        props: {
          decorations(state) {
            return sourceAnnotationsPluginKey.getState(state);
          },
          handleClick(_view, _pos, event) {
            if (!onSelect) return false;
            const target = event.target as HTMLElement | null;
            const mark = target?.closest<HTMLElement>("[data-annotation-id]");
            const id = mark?.dataset.annotationId;
            if (id) onSelect(id);
            return false;
          },
        },
      }),
    ];
  },
});
