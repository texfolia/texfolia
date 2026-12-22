import {
  Extension,
  type Extensions,
  InputRule,
  textblockTypeInputRule,
} from "@tiptap/core";
import { Dropcursor, Gapcursor, Placeholder } from "@tiptap/extensions";
import type { NodeType } from "@tiptap/pm/model";
import {
  liftListItem,
  sinkListItem,
  splitListItem,
} from "@tiptap/pm/schema-list";
import type * as Y from "yjs";

import {
  headingLevels,
  latexExtensions,
  LatexHeading,
  LatexInline,
  LatexMathBlock,
  LatexRawBlock,
} from "#lib/editor/rich-text/latex/schema.ts";
import {
  markdownExtensions,
  MarkdownInline,
  MarkdownRawBlock,
} from "#lib/editor/rich-text/markdown/schema.ts";

import {
  HeadingView,
  openSelectedSource,
  type SourceEditing,
  sourceViewRenderer,
} from "./source-views";

/**
 * Undo and redo through the file's shared `Y.UndoManager`, so they follow
 * the same history in source and visual mode.
 */
const SourceHistory = Extension.create<{
  undoManager: Y.UndoManager | null;
}>({
  name: "sourceHistory",
  addOptions: () => ({ undoManager: null }),
  addKeyboardShortcuts() {
    const undo = () => {
      this.options.undoManager?.undo();
      return true;
    };
    const redo = () => {
      this.options.undoManager?.redo();
      return true;
    };
    return { "Mod-z": undo, "Shift-Mod-z": redo, "Mod-y": redo };
  },
});

const LatexKeymap = Extension.create({
  name: "latexKeymap",
  addKeyboardShortcuts() {
    const item = () => this.editor.schema.nodes.item as NodeType;
    return {
      Enter: ({ editor }) =>
        openSelectedSource(editor.view) ||
        splitListItem(item())(editor.state, editor.view.dispatch),
      Tab: ({ editor }) =>
        sinkListItem(item())(editor.state, editor.view.dispatch),
      "Shift-Tab": ({ editor }) =>
        liftListItem(item())(editor.state, editor.view.dispatch),
    };
  },
  addInputRules() {
    const latex = this.editor.schema.nodes.latex as NodeType;
    return [
      new InputRule({
        find: /(?:^|[^\\])(\\([a-zA-Z]+)\*?(?:\[[^\]]*\]){0,2}\{[^{}\n]+\})$/,
        handler: ({ state, range, match }) => {
          const raw = match[1] ?? "";
          const command = match[2] ?? "";
          const kind = /^(?:[a-z]*cite[a-z]*|nocite)$/i.test(command)
            ? "cite"
            : /^(?:ref|eqref|autoref|pageref|cref)$/i.test(command)
              ? "ref"
              : null;
          if (!kind) return null;
          const start = range.to - raw.length;
          state.tr.replaceWith(start, range.to, latex.create({ kind, raw }));
        },
      }),
      // `$x$` typed in visual mode is math, not dollar signs.
      new InputRule({
        find: /(?:^|[^\\$])(\$([^$\s\\](?:[^$]*[^$\s])?)\$)$/,
        handler: ({ state, range, match }) => {
          const whole = match[1] ?? "";
          const start = range.from + (match[0]?.length ?? 0) - whole.length;
          state.tr.replaceWith(
            start,
            range.to,
            latex.create({ kind: "math", raw: whole }),
          );
        },
      }),
    ];
  },
});

/** Rich-text editor extensions for LaTeX source files. */
export function latexEditorExtensions({
  editing,
  undoManager,
  placeholder,
}: {
  editing: SourceEditing;
  undoManager: Y.UndoManager;
  placeholder: string;
}): Extensions {
  const views = sourceViewRenderer(editing);
  const replaced = new Set<unknown>([
    LatexHeading,
    LatexInline,
    LatexMathBlock,
    LatexRawBlock,
  ]);
  return [
    ...latexExtensions.filter((extension) => !replaced.has(extension)),
    LatexHeading.extend({
      addNodeView:
        () =>
        ({ node }) =>
          new HeadingView(node, headingLevels),
    }),
    LatexInline.extend({ addNodeView: () => views }),
    LatexMathBlock.extend({ addNodeView: () => views }),
    LatexRawBlock.extend({ addNodeView: () => views }),
    SourceHistory.configure({ undoManager }),
    LatexKeymap,
    Gapcursor,
    Dropcursor,
    Placeholder.configure({ placeholder }),
  ];
}

function nextMarker(marker: string) {
  const ordered = /^(\d+)([.)])(\s+)/.exec(marker);
  if (ordered) return `${Number(ordered[1]) + 1}${ordered[2]}${ordered[3]}`;
  return marker.replace(/\[[xX]\]/, "[ ]");
}

const MarkdownKeymap = Extension.create({
  name: "markdownKeymap",
  addKeyboardShortcuts() {
    const toParagraph = (types: string[]) => () => {
      const { state, view } = this.editor;
      const { $from, empty } = state.selection;
      const parent = $from.parent;
      if (!empty || $from.parentOffset > 0 || !types.includes(parent.type.name))
        return false;
      view.dispatch(
        state.tr.setNodeMarkup($from.before(), state.schema.nodes.paragraph, {
          gap: parent.attrs.gap,
        }),
      );
      return true;
    };
    const indent = (deeper: boolean) => () => {
      const { state, view } = this.editor;
      const { $from } = state.selection;
      const parent = $from.parent;
      if (parent.type.name !== "item") return false;
      const current = String(parent.attrs.indent);
      const next = deeper
        ? `${current}  `
        : current.replace(/(?: {1,2}|\t)$/, "");
      if (next !== current)
        view.dispatch(
          state.tr.setNodeMarkup($from.before(), undefined, {
            ...parent.attrs,
            indent: next,
          }),
        );
      return true;
    };
    return {
      Enter: () => {
        const { state, view } = this.editor;
        if (openSelectedSource(view)) return true;
        const { $from, empty } = state.selection;
        const parent = $from.parent;
        if (!empty || !["item", "quote"].includes(parent.type.name))
          return false;
        if (!parent.content.size) return toParagraph(["item", "quote"])();
        const attrs =
          parent.type.name === "item"
            ? {
                ...parent.attrs,
                marker: nextMarker(String(parent.attrs.marker)),
              }
            : parent.attrs;
        const tr = state.tr.split($from.pos, 1, [{ type: parent.type, attrs }]);
        // One line apart, so the two stay one list.
        tr.setNodeMarkup($from.before(), undefined, {
          ...parent.attrs,
          gap: "\n",
        });
        view.dispatch(tr.scrollIntoView());
        return true;
      },
      Backspace: toParagraph(["item", "quote", "heading"]),
      Tab: indent(true),
      "Shift-Tab": indent(false),
    };
  },
  addInputRules() {
    const nodes = this.editor.schema.nodes;
    return [
      textblockTypeInputRule({
        find: /^(#{1,6}) $/,
        type: nodes.heading as NodeType,
        getAttributes: (match) => ({ marker: `${match[1]} ` }),
      }),
      textblockTypeInputRule({
        find: /^([-*+]|\d{1,9}[.)]) $/,
        type: nodes.item as NodeType,
        getAttributes: (match) => ({ marker: `${match[1]} `, indent: "" }),
      }),
      textblockTypeInputRule({
        find: /^> $/,
        type: nodes.quote as NodeType,
        getAttributes: () => ({ prefix: "> " }),
      }),
      textblockTypeInputRule({
        find: /^```([\w+-]*) $/,
        type: nodes.codeBlock as NodeType,
        getAttributes: (match) => ({
          open: `\`\`\`${match[1] ?? ""}\n`,
          close: "\n```",
        }),
      }),
    ];
  },
});

/** Rich-text editor for Markdown files; mentions are added by the caller. */
export function markdownEditorExtensions({
  editing,
  undoManager,
  placeholder,
  mention,
}: {
  editing: SourceEditing;
  undoManager: Y.UndoManager;
  placeholder: string;
  mention: Extensions[number];
}): Extensions {
  const views = sourceViewRenderer(editing);
  const replaced = new Set<unknown>([MarkdownInline, MarkdownRawBlock]);
  return [
    ...markdownExtensions.filter(
      (extension) => !replaced.has(extension) && extension.name !== "mention",
    ),
    MarkdownInline.extend({ addNodeView: () => views }),
    MarkdownRawBlock.extend({ addNodeView: () => views }),
    mention,
    SourceHistory.configure({ undoManager }),
    MarkdownKeymap,
    Gapcursor,
    Dropcursor,
    Placeholder.configure({ placeholder }),
  ];
}
