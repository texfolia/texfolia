import {
  type Extension,
  type Range,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  WidgetType,
} from "@codemirror/view";

import reviewStyles from "#lib/components/editor/review-annotations.module.css";

export type SourceAnnotationKind = "comment" | "suggestion";

export type SourceAnnotation = {
  id: string;
  kind: SourceAnnotationKind;
  from: number;
  to: number;
  selected?: boolean;
  replacement?: string;
};

export type SourceAnnotationResolver = (
  source: string,
) => readonly SourceAnnotation[];

export type SourceSelectionRange = {
  source: string;
  from: number;
  to: number;
};

/** The whole lines that a range of the source is in. */
export function linesAround(
  source: string,
  from: number,
  to = from,
): SourceSelectionRange {
  const end = source.indexOf("\n", to);
  return {
    source,
    from: source.slice(0, from).lastIndexOf("\n") + 1,
    to: end < 0 ? source.length : end,
  };
}

export type EditorAnnotations = {
  resolve: SourceAnnotationResolver;
  version: () => unknown;
  onSelect?: (id: string) => void;
};

export const setSourceAnnotationsEffect =
  StateEffect.define<SourceAnnotationResolver | null>();

class SuggestionReplacementWidget extends WidgetType {
  constructor(
    private readonly id: string,
    private readonly replacement: string,
  ) {
    super();
  }

  override eq(other: SuggestionReplacementWidget) {
    return this.id === other.id && this.replacement === other.replacement;
  }

  override toDOM() {
    const span = document.createElement("span");
    span.className = reviewStyles.replacement ?? "";
    span.dataset.annotationId = this.id;
    span.dataset.annotationKind = "suggestion";
    span.textContent =
      this.replacement.length > 0 ? this.replacement : "(delete)";
    return span;
  }
}

function buildDecorations(
  docText: string,
  annotations: readonly SourceAnnotation[],
): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const sorted = [...annotations].sort(
    (a, b) => a.from - b.from || a.to - b.to,
  );
  for (const annotation of sorted) {
    const from = Math.max(0, Math.min(annotation.from, docText.length));
    const to = Math.max(from, Math.min(annotation.to, docText.length));
    if (from >= to) continue;
    const classes = [
      annotation.kind === "suggestion"
        ? reviewStyles.suggestion
        : reviewStyles.comment,
      ...(annotation.selected ? [reviewStyles.selected] : []),
    ]
      .filter(Boolean)
      .join(" ");
    ranges.push(
      Decoration.mark({
        class: classes,
        attributes: {
          "data-annotation-id": annotation.id,
          "data-annotation-kind": annotation.kind,
        },
      }).range(from, to),
    );
    if (
      annotation.kind === "suggestion" &&
      annotation.selected &&
      annotation.replacement !== undefined
    ) {
      ranges.push(
        Decoration.widget({
          widget: new SuggestionReplacementWidget(
            annotation.id,
            annotation.replacement,
          ),
          side: 1,
        }).range(to),
      );
    }
  }
  return Decoration.set(ranges, true);
}

const annotationResolverField =
  StateField.define<SourceAnnotationResolver | null>({
    create: () => null,
    update(value, tr) {
      for (const effect of tr.effects) {
        if (effect.is(setSourceAnnotationsEffect)) return effect.value;
      }
      return value;
    },
  });

const annotationDecorationsField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(decorations, tr) {
    let changed = tr.docChanged;
    for (const effect of tr.effects) {
      if (effect.is(setSourceAnnotationsEffect)) changed = true;
    }
    if (!changed) return decorations;
    const resolve = tr.state.field(annotationResolverField);
    if (!resolve) return Decoration.none;
    const docText = tr.state.doc.toString();
    const annotations = resolve(docText);
    if (annotations.length === 0) return Decoration.none;
    return buildDecorations(docText, annotations);
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function sourceAnnotationsExtension(options?: {
  onSelect?: (id: string) => void;
}): Extension {
  const handlers = options?.onSelect
    ? [
        EditorView.domEventHandlers({
          mousedown(event) {
            const target = event.target as HTMLElement | null;
            const mark = target?.closest<HTMLElement>("[data-annotation-id]");
            const id = mark?.dataset.annotationId;
            if (id) options.onSelect?.(id);
            return false;
          },
        }),
      ]
    : [];
  return [annotationResolverField, annotationDecorationsField, ...handlers];
}
