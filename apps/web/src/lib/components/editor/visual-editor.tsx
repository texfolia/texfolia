import { type ChainedCommands, Editor as TiptapEditor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { useEffect, useImperativeHandle, useRef } from "react";

import { extractLatexMacros } from "#lib/editor/math/math.ts";
import {
  setSourceAnnotations,
  SourceAnnotations,
} from "#lib/editor/rich-text/annotations.ts";
import { SourceBinding } from "#lib/editor/rich-text/binding.ts";
import {
  latexEditorExtensions,
  markdownEditorExtensions,
} from "#lib/editor/rich-text/extensions.ts";
import { sourceFormatFor } from "#lib/editor/rich-text/formats.ts";
import { markdownExtensions } from "#lib/editor/rich-text/markdown/schema.ts";
import type { VisualMode } from "#lib/editor/rich-text/visual-mode.ts";

import type { CodeEditorProps } from "./code-editor.tsx";
import type { EditorAction } from "./editor-actions.ts";

import styles from "./visual-editor.module.css";

interface VisualEditorProps extends Pick<
  CodeEditorProps,
  | "ref"
  | "session"
  | "initialSelection"
  | "readOnly"
  | "resolveAnnotations"
  | "onSelectAnnotation"
  | "onLocate"
  | "onReview"
  | "onRegisterActions"
> {
  mode: VisualMode;
  resolveImage: (path: string) => string | undefined;
}

export function VisualEditor(props: VisualEditorProps) {
  const { ref, session, resolveAnnotations } = props;
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<TiptapEditor>(null);
  const binding = useRef<SourceBinding>(undefined);

  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  function sourceSelection() {
    if (!editor.current || !binding.current) return;
    const { anchor, head } = editor.current.state.selection;
    return {
      anchor: binding.current.toSource(anchor),
      head: binding.current.toSource(head),
    };
  }
  useImperativeHandle(ref, () => ({ sourceSelection }), []);

  useEffect(() => {
    if (!host.current) return;
    const { mode, readOnly, initialSelection } = latest.current;
    const { doc, ytext, undoManager } = session;
    const format = sourceFormatFor(mode);
    const content = ytext.toString();

    const editing = {
      edit: (pos: number, node: Node, raw: string) =>
        view.view.dispatch(
          view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, raw }),
        ),
      readOnly: () => readOnly,
      imageUrl: (path: string) => latest.current.resolveImage(path),
      macros: () =>
        mode === "latex" ? extractLatexMacros(ytext.toString()) : {},
    };
    const mention = markdownExtensions.find(({ name }) => name === "mention");

    const view = new TiptapEditor({
      element: host.current,
      editable: !readOnly,
      extensions: [
        ...(mode === "markdown" && mention
          ? markdownEditorExtensions({
              editing,
              undoManager,
              placeholder: "Start writing…",
              mention,
            })
          : latexEditorExtensions({
              editing,
              undoManager,
              placeholder: "Start writing LaTeX…",
            })),
        SourceAnnotations.configure({
          getBinding: () => binding.current,
          getSourceText: () => ytext.toString(),
          onSelect: (id) => latest.current.onSelectAnnotation(id),
        }),
      ],
      editorProps: { attributes: { "aria-label": "Visual editor" } },
    });
    view.commands.setContent(format.parse(content, view.schema).toJSON(), {
      emitUpdate: false,
    });
    const source = new SourceBinding(
      view,
      { doc, text: ytext, undoManager },
      format,
      800,
      content,
      0,
    );
    editor.current = view;
    binding.current = source;
    if (initialSelection)
      source.selectSource(initialSelection.anchor, initialSelection.head);

    const command = (
      change: (chain: ChainedCommands) => ChainedCommands,
      name: string,
      attributes?: Record<string, unknown>,
    ): EditorAction => ({
      run: () => change(view.chain().focus()).run(),
      pressed: () => view.isActive(name, attributes),
    });
    const heading = (level: number) =>
      command(
        (chain) => chain.toggleNode("heading", "paragraph", { level }),
        "heading",
        { level },
      );
    const review = (kind: "comment" | "suggestion") => ({
      run: () => {
        const { from, to, $from: start, empty } = view.state.selection;
        const range = source.sourceRange(
          empty ? start.start() : from,
          empty ? start.end() : to,
        );
        latest.current.onReview(kind, { source: ytext.toString(), ...range });
      },
    });

    latest.current.onRegisterActions({
      comment: review("comment"),
      ...(mode === "latex" && {
        locate: {
          run: () => {
            const head = sourceSelection()?.head;
            if (head === undefined) return;
            const before = ytext.toString().slice(0, head);
            latest.current.onLocate(before.split("\n").length);
          },
        },
      }),
      ...(!readOnly && {
        insertText: (text) => {
          const { from, to } = view.state.selection;
          const range = source.sourceRange(from, to);
          source.editSource(range.from, range.to, text);
          view.commands.focus();
        },
        suggest: review("suggestion"),
        bold: command((chain) => chain.toggleMark("bold"), "bold"),
        italic: command((chain) => chain.toggleMark("italic"), "italic"),
        code: command((chain) => chain.toggleMark("code"), "code"),
        paragraph: command((chain) => chain.setNode("paragraph"), "paragraph"),
        section: heading(1),
        subsection: heading(2),
        bullets: command(
          (chain) => chain.toggleWrap("bulletList"),
          "bulletList",
        ),
        numbering: command(
          (chain) => chain.toggleWrap("orderedList"),
          "orderedList",
        ),
      }),
    });

    return () => {
      latest.current.onRegisterActions(null);
      source.destroy();
      view.destroy();
      binding.current = undefined;
      editor.current = null;
    };
  }, [session]);

  useEffect(() => {
    const view = editor.current;
    view?.view.dispatch(
      setSourceAnnotations(view.state.tr, resolveAnnotations),
    );
  }, [session, resolveAnnotations]);

  return <div ref={host} className={styles.surface} />;
}
