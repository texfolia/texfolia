import { Extension } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import {
  type EditorState,
  Plugin,
  PluginKey,
  type Transaction,
} from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import {
  type SourceBinding,
  type SourceFormat,
  sourceMapFor,
  sourceSyncMeta,
} from "./binding";

/** A comment's range in the source text. */
export type SourceRange = { id: string; from: number; to: number };

export type SourceDecorationOptions = {
  format: SourceFormat;
  doc: Y.Doc;
  text: Y.Text;
  awareness?: Awareness;
  /** Optional binding for O(block) position mapping without full-doc serialization. */
  binding?: () => SourceBinding | null;
  /** Comment ranges in the source, and the open one. */
  comments: () => { ranges: readonly SourceRange[]; activeId?: string };
  onSelectComment?: (id: string) => void;
};

const key = new PluginKey<DecorationSet>("texfolia/sourceDecorations");

/** Asks the decorations to update, such as after comments change. */
export const refreshDecorations = (
  dispatch: (tr: Transaction) => void,
  state: EditorState,
) => dispatch(state.tr.setMeta(key, true).setMeta("addToHistory", false));

type CursorState = {
  cursor?: { anchor: unknown; head: unknown } | null;
  user?: { name?: string; color?: string };
};

function absolute(doc: Y.Doc, text: Y.Text, position: unknown) {
  try {
    const relative = Y.createRelativePositionFromJSON(position);
    const resolved = Y.createAbsolutePositionFromRelativePosition(
      relative,
      doc,
    );
    return resolved && resolved.type === text ? resolved.index : null;
  } catch {
    return null;
  }
}

function build(
  options: SourceDecorationOptions,
  doc: ProseMirrorNode,
): DecorationSet {
  const { ranges, activeId } = options.comments();
  const remoteCursors: {
    client: number;
    anchor: number;
    head: number;
    color: string;
    name: string;
  }[] = [];
  const awareness = options.awareness;
  if (awareness) {
    for (const [client, raw] of awareness.getStates()) {
      if (client === awareness.clientID) continue;
      const state = raw as CursorState;
      const cursor = state.cursor;
      if (!cursor?.anchor || !cursor.head) continue;
      const anchor = absolute(options.doc, options.text, cursor.anchor);
      const head = absolute(options.doc, options.text, cursor.head);
      if (anchor === null || head === null) continue;
      remoteCursors.push({
        client,
        anchor,
        head,
        color: state.user?.color ?? "#2563eb",
        name: state.user?.name ?? "Collaborator",
      });
    }
  }
  if (!ranges.length && !remoteCursors.length) return DecorationSet.empty;

  const size = doc.content.size;
  const binding = options.binding?.();
  const useBinding = !!binding && binding.editor.state.doc === doc;
  let fallbackMap: ReturnType<typeof sourceMapFor> | undefined;
  const toPos = (offset: number) => {
    if (useBinding) return Math.min(size, binding.toPosition(offset));
    fallbackMap ??= sourceMapFor(options.format, doc);
    return Math.min(size, fallbackMap.toPosition(offset));
  };

  const decorations: Decoration[] = [];
  for (const range of ranges) {
    const from = toPos(range.from);
    const to = toPos(range.to);
    if (to <= from) continue;
    decorations.push(
      Decoration.inline(from, to, {
        class:
          range.id === activeId ? "rt-comment rt-comment-active" : "rt-comment",
        "data-comment-id": range.id,
      }),
    );
  }
  for (const { client, anchor, head, color, name } of remoteCursors) {
    const from = toPos(Math.min(anchor, head));
    const to = toPos(Math.max(anchor, head));
    if (to > from)
      decorations.push(
        Decoration.inline(from, to, {
          class: "rt-remote-selection",
          style: `background-color: ${color}33`,
        }),
      );
    decorations.push(
      Decoration.widget(
        toPos(head),
        () => {
          const caret = document.createElement("span");
          caret.className = "rt-remote-caret";
          caret.style.borderColor = color;
          caret.setAttribute("aria-hidden", "true");
          const label = document.createElement("span");
          label.className = "rt-remote-name";
          label.style.backgroundColor = color;
          label.textContent = name;
          caret.appendChild(label);
          return caret;
        },
        { key: `${client}:${color}:${name}`, side: 1 },
      ),
    );
  }
  return DecorationSet.create(doc, decorations);
}

/**
 * Shows review comments and collaborators' cursors, which live in the source
 * text, at their places in a visual editor, and shares this editor's cursor
 * the same way source mode does, so both modes see each other.
 */
export const SourceDecorations = Extension.create<SourceDecorationOptions>({
  name: "sourceDecorations",

  addProseMirrorPlugins() {
    const options = this.options;
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_config, state) => build(options, state.doc),
          apply: (tr, value, _old, state) => {
            if (tr.getMeta(key) || tr.getMeta(sourceSyncMeta))
              return build(options, state.doc);
            if (tr.docChanged)
              // oxlint-disable-next-line unicorn/no-array-method-this-argument -- DecorationSet.map takes (mapping, doc)
              return value.map(tr.mapping, state.doc);
            return value;
          },
        },
        props: {
          decorations: (state) => key.getState(state),
          handleDOMEvents: {
            click: (_view, event) => {
              const target = event.target;
              const comment =
                target instanceof Element
                  ? target.closest("[data-comment-id]")
                  : null;
              const id = comment?.getAttribute("data-comment-id");
              if (id) options.onSelectComment?.(id);
              return false;
            },
          },
        },
        view: (view) => {
          const awareness = options.awareness;
          let shareFrame = 0;
          const refresh = () => {
            if (!view.isDestroyed)
              refreshDecorations(view.dispatch, view.state);
          };
          const share = () => {
            if (view.isDestroyed) return;
            if (!awareness?.getLocalState()) return;
            if (!view.hasFocus()) return;
            const binding = options.binding?.();
            const { anchor, head } = view.state.selection;
            let anchorOffset: number;
            let headOffset: number;
            if (binding) {
              anchorOffset = binding.toSource(anchor);
              headOffset =
                head === anchor ? anchorOffset : binding.toSource(head);
            } else {
              const map = sourceMapFor(options.format, view.state.doc);
              anchorOffset = map.toSource(anchor);
              headOffset = head === anchor ? anchorOffset : map.toSource(head);
            }
            awareness.setLocalStateField("cursor", {
              anchor: Y.createRelativePositionFromTypeIndex(
                options.text,
                anchorOffset,
              ),
              head: Y.createRelativePositionFromTypeIndex(
                options.text,
                headOffset,
              ),
            });
          };
          const scheduleShare = () => {
            cancelAnimationFrame(shareFrame);
            shareFrame = requestAnimationFrame(share);
          };
          const blur = () => {
            cancelAnimationFrame(shareFrame);
            if (awareness?.getLocalState()?.cursor)
              awareness.setLocalStateField("cursor", null);
          };
          const changed = ({
            added,
            updated,
            removed,
          }: Record<string, number[]>) => {
            const others = [...added!, ...updated!, ...removed!].some(
              (client) => client !== awareness?.clientID,
            );
            if (others) refresh();
          };
          awareness?.on("change", changed);
          view.dom.addEventListener("focus", scheduleShare);
          view.dom.addEventListener("blur", blur);
          return {
            update: (_view, previous) => {
              if (
                !previous.selection.eq(view.state.selection) ||
                !previous.doc.eq(view.state.doc)
              )
                scheduleShare();
            },
            destroy: () => {
              awareness?.off("change", changed);
              view.dom.removeEventListener("focus", scheduleShare);
              view.dom.removeEventListener("blur", blur);
              blur();
            },
          };
        },
      }),
    ];
  },
});
