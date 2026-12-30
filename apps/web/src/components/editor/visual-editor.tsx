import { type ChainedCommands, Editor as TiptapEditor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { NodeSelection, type Selection } from "@tiptap/pm/state";
import { useEffect, useImperativeHandle, useRef, useState } from "react";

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
import type {
  FormKind,
  FormTarget,
} from "#lib/editor/rich-text/source-views.ts";
import type { VisualMode } from "#lib/editor/rich-text/visual-mode.ts";
import { undoActions } from "#lib/projects/commands.ts";

import type { CodeEditorProps } from "./code-editor.tsx";
import { canEditInForm, SourceForm } from "./source-form.tsx";

import styles from "./visual-editor.module.css";

type SourceSelection = NonNullable<CodeEditorProps["initialSelection"]>;

interface VisualEditorProps extends Pick<
  CodeEditorProps,
  | "ref"
  | "session"
  | "initialSelection"
  | "readOnly"
  | "projectPaths"
  | "getAnalysis"
  | "resolveAnnotations"
  | "onSelectAnnotation"
  | "onLocate"
  | "onCursorChange"
  | "onReview"
  | "onAskAgent"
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
  const [form, setForm] = useState<FormTarget>();

  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });

  /** The selection that visual mode opened with, and what it was in the source. */
  const opened = useRef<{ selection: Selection; source: SourceSelection }>(
    undefined,
  );

  function sourceSelection(): SourceSelection | undefined {
    if (!editor.current || !binding.current) return;
    const { selection } = editor.current.state;
    if (opened.current?.selection.eq(selection)) return opened.current.source;
    const { anchor, head } = selection;
    // A block that is selected whole, like the preamble, is not selected text.
    if (selection instanceof NodeSelection) {
      const start = binding.current.toSource(anchor);
      return { anchor: start, head: start };
    }
    return {
      anchor: binding.current.toSource(anchor),
      head: binding.current.toSource(head),
    };
  }
  function scrollTo(offset: number) {
    if (!editor.current || !binding.current) return;
    const { node } = editor.current.view.domAtPos(
      binding.current.toPosition(offset),
    );
    const element = node instanceof Element ? node : node.parentElement;
    element?.scrollIntoView({ block: "nearest" });
  }
  useImperativeHandle(ref, () => ({ sourceSelection, scrollTo }), []);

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
      openForm: (target: FormTarget) => {
        if (mode !== "latex" || !canEditInForm(target)) return false;
        setForm(target);
        return true;
      },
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
    opened.current = {
      selection: view.state.selection,
      source: initialSelection ?? { anchor: 0, head: 0 },
    };
    const reportCursor = () => {
      const selection = sourceSelection();
      if (!selection) return;
      const { anchor, head } = selection;
      const text = ytext.toString();
      const start = text.lastIndexOf("\n", head - 1) + 1;
      latest.current.onCursorChange({
        line: text.slice(0, start).split("\n").length,
        col: head - start + 1,
        selected: Math.abs(head - anchor),
      });
    };
    view.on("selectionUpdate", reportCursor);

    const command = (change: (chain: ChainedCommands) => ChainedCommands) => ({
      run: () => change(view.chain().focus()).run(),
    });
    const block = (name: string, attributes: Record<string, unknown>) =>
      command((chain) => chain.toggleNode(name, "paragraph", attributes));
    const heading = (name: string, marker: string) =>
      block("heading", mode === "latex" ? { command: name } : { marker });
    const list = (environment: string, marker: string) =>
      mode === "latex"
        ? command((chain) => toggleLatexList(chain, environment))
        : block("item", { marker });
    const insert = (kind: FormKind) => ({
      run: () =>
        setForm({
          kind,
          raw: templates[kind],
          current: () => templates[kind],
          save: (raw) => insertSource(view, kind, raw),
        }),
    });
    /** The source of the selection, or of the block that the caret is in. */
    const selected = () => {
      const { from, to, $from: start, empty } = view.state.selection;
      const range = source.sourceRange(
        empty ? start.start() : from,
        empty ? start.end() : to,
      );
      return { source: ytext.toString(), ...range };
    };
    const review = (kind: "comment" | "suggestion") => ({
      run: () => latest.current.onReview(kind, selected()),
    });

    latest.current.onRegisterActions({
      comment: review("comment"),
      ask: { run: () => latest.current.onAskAgent(selected()) },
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
        ...undoActions(session.undoManager, () => view.commands.focus()),
        suggest: review("suggestion"),
        bold: command((chain) => chain.toggleMark("bold")),
        italic: command((chain) => chain.toggleMark("italic")),
        code: command((chain) => chain.toggleMark("code")),
        ...(mode === "latex" && {
          figure: insert("figure"),
          table: insert("table"),
          cite: insert("cite"),
        }),
        paragraph: command((chain) => chain.setNode("paragraph")),
        section: heading("section", "# "),
        subsection: heading("subsection", "## "),
        bullets: list("itemize", "- "),
        numbering: list("enumerate", "1. "),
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

  return (
    <>
      <div ref={host} className={styles.surface} />
      <SourceForm
        target={form}
        images={props.projectPaths}
        citations={props.getAnalysis().citations}
        onClosed={() => editor.current?.commands.focus()}
      />
    </>
  );
}

function toggleLatexList(chain: ChainedCommands, environment: string) {
  return chain
    .toggleList("list", "item", false, {
      environment,
      open: `\\begin{${environment}}`,
      close: `\n\\end{${environment}}`,
    })
    .command(({ tr }) => {
      const { $from: start } = tr.selection;
      // The new item's own line break is enough between it and the next.
      if (start.depth > 1 && start.node(-1).type.name === "item")
        tr.setNodeAttribute(start.before(), "gap", "");
      return true;
    });
}

const templates: Record<FormKind, string> = {
  figure: `\\begin{figure}[htbp]
  \\centering
  \\includegraphics[width=0.8\\linewidth]{}
\\end{figure}`,
  table: `\\begin{table}[htbp]
  \\centering
  \\begin{tabular}{lll}
    \\hline
     &  &  \\\\
    \\hline
     &  &  \\\\
     &  &  \\\\
    \\hline
  \\end{tabular}
\\end{table}`,
  cite: "\\cite{}",
};

/** Puts a citation at the cursor, or a float after the block it is in. */
function insertSource(view: TiptapEditor, kind: FormKind, raw: string) {
  const { state } = view;
  const { latex, rawBlock } = state.schema.nodes;
  if (kind === "cite") {
    view.view.dispatch(
      state.tr.replaceSelectionWith(latex!.create({ kind, raw }), false),
    );
    return;
  }
  const { $from: start, from, to } = state.selection;
  const block = start.depth ? start.node(1) : start.nodeAfter;
  const isEnd = block?.attrs.kind === "end";
  const after = start.depth ? start.after(1) : isEnd ? from : to;
  view.view.dispatch(
    state.tr.insert(after, rawBlock!.create({ kind, raw })).scrollIntoView(),
  );
}
