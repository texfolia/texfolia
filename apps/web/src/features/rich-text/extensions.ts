import {
  Extension,
  type Extensions,
  textblockTypeInputRule,
} from "@tiptap/core";
import { Dropcursor, Gapcursor, Placeholder } from "@tiptap/extensions";
import type { NodeType } from "@tiptap/pm/model";
import type * as Y from "yjs";

import {
  markdownExtensions,
  MarkdownInline,
  MarkdownRawBlock,
} from "~/features/rich-text/markdown/schema";

import {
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
      "Mod-b": ({ editor }) => editor.commands.toggleMark("bold"),
      "Mod-i": ({ editor }) => editor.commands.toggleMark("italic"),
      "Mod-e": ({ editor }) => editor.commands.toggleMark("code"),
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
