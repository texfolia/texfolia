import type { Editor } from "@tiptap/core";
import type { PluginKey } from "@tiptap/pm/state";
import {
  exitSuggestion,
  type SuggestionKeyDownProps,
  type SuggestionOptions,
  type SuggestionProps,
} from "@tiptap/suggestion";
import { cn } from "cn";
import { type ReactNode, useEffect, useSyncExternalStore } from "react";

import { createStore, type Store } from "#/lib/external-store";

export type SuggestionItem = {
  id: string;
  label: string;
  detail?: string;
  icon?: ReactNode;
};

export type SuggestionState = {
  items: readonly SuggestionItem[];
  index: number;
  rect: DOMRect | null;
  select: (item: SuggestionItem) => void;
} | null;

export function createSuggestionStore() {
  return createStore<SuggestionState>(null);
}

/**
 * Connects a Tiptap suggestion (`@`, `/`) to a store the list below renders,
 * with the keyboard the assistant prompt always had: arrows move, Enter or
 * Tab picks, Escape closes.
 */
export function suggestionRender(
  store: Store<SuggestionState>,
  pluginKey: PluginKey,
): NonNullable<SuggestionOptions<SuggestionItem>["render"]> {
  return () => {
    let editor: Editor | null = null;
    const show = (props: SuggestionProps<SuggestionItem>) => {
      editor = props.editor;
      const items = props.items;
      if (!items.length) {
        store.set(null);
        return;
      }
      const current = store.get();
      store.set({
        items,
        index: Math.min(current?.index ?? 0, items.length - 1),
        rect: props.clientRect?.() ?? null,
        select: (item) => props.command(item),
      });
    };
    return {
      onStart: (props) => {
        store.set(null);
        show(props);
      },
      onUpdate: show,
      onExit: () => store.set(null),
      onKeyDown: ({ event }: SuggestionKeyDownProps) => {
        const state = store.get();
        if (!state || event.isComposing) return false;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const step = event.key === "ArrowDown" ? 1 : -1;
          store.set({
            ...state,
            index:
              (state.index + step + state.items.length) % state.items.length,
          });
          return true;
        }
        if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") {
          const item = state.items[state.index];
          if (!item) return false;
          state.select(item);
          return true;
        }
        if (event.key === "Escape") {
          store.set(null);
          if (editor) exitSuggestion(editor.view, pluginKey);
          return true;
        }
        return false;
      },
    };
  };
}

/** The open list's id and active option, for the editor's ARIA attributes. */
export function useSuggestionAria(
  editor: Editor | null,
  stores: readonly { store: Store<SuggestionState>; id: string }[],
) {
  const open = useSyncExternalStore(
    (listener) => {
      const stops = stores.map(({ store }) => store.subscribe(listener));
      return () => {
        for (const stop of stops) stop();
      };
    },
    () => {
      for (const { store, id } of stores) {
        const state = store.get();
        if (state) return `${id}:${state.index}`;
      }
      return "";
    },
    () => "",
  );
  useEffect(() => {
    const dom = editor?.isDestroyed ? null : editor?.view.dom;
    if (!dom) return;
    const [id, index] = open ? open.split(":") : [];
    dom.setAttribute("aria-autocomplete", "list");
    if (id) {
      dom.setAttribute("aria-controls", id);
      dom.setAttribute("aria-activedescendant", `${id}-${index}`);
      dom.setAttribute("aria-expanded", "true");
    } else {
      dom.removeAttribute("aria-controls");
      dom.removeAttribute("aria-activedescendant");
      dom.setAttribute("aria-expanded", "false");
    }
  }, [editor, open]);
}

/**
 * The options of an open suggestion. `above` sits above the input box, as the
 * assistant prompt's file list always has; `caret` follows the cursor.
 */
export function SuggestionList({
  store,
  id,
  label,
  placement,
}: {
  store: Store<SuggestionState>;
  id: string;
  label: string;
  placement: "above" | "caret";
}) {
  const state = useSyncExternalStore(store.subscribe, store.get, () => null);
  if (!state) return null;
  const caret = placement === "caret" && state.rect;
  return (
    <ul
      id={id}
      role="listbox"
      aria-label={label}
      className={cn(
        "bg-popover text-popover-foreground ring-foreground/10 z-50 max-h-56 overflow-y-auto rounded-lg p-1 text-xs shadow-md ring-1",
        caret ? "fixed w-64" : "absolute inset-x-0 bottom-full mb-1",
      )}
      style={
        caret
          ? {
              left: Math.min(state.rect!.left, window.innerWidth - 272),
              top: state.rect!.bottom + 4,
            }
          : undefined
      }
    >
      {state.items.map((item, index) => (
        // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- The editor handles the keyboard.
        <li
          key={item.id}
          id={`${id}-${index}`}
          role="option"
          aria-selected={index === state.index}
          className={cn(
            "flex cursor-default items-center gap-2 rounded-md px-2 py-1",
            index === state.index && "bg-accent text-accent-foreground",
          )}
          // The editor keeps focus.
          onPointerDown={(event) => event.preventDefault()}
          onPointerMove={() => {
            if (store.get()?.index !== index) store.set({ ...state, index });
          }}
          onClick={() => state.select(item)}
        >
          {item.icon}
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.detail && (
            <span className="text-muted-foreground min-w-0 shrink truncate">
              {item.detail}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
