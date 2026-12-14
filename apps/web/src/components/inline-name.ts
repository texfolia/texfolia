import { createInlineEdit, definePrimitive } from "@ui-sdk/core";
import { createParts } from "@ui-sdk/solid/primitive";

type InlineNameOptions = {
  /** The id being renamed, or `null`. Setting it starts or cancels an edit. */
  editing?: string | null;
  /** Runs when an edit starts or ends, with the id or `null`. */
  onEditingChange?: (id: string | null) => void;
  value?: (id: string) => string;
  commit?: (id: string, text: string) => boolean;
};

type InlineNameState = {
  editing: string | null;
  requested: string | null;
};

const inlineName = definePrimitive({
  name: "inline-name",
  options: {
    editing: "value",
    onEditingChange: "callback",
    value: "value",
    commit: "action",
  },
  state: (options: InlineNameOptions): InlineNameState => ({
    editing: null,
    requested: options.editing ?? null,
  }),
  sync: (options) => ({ requested: options.editing ?? null }),
  api: (context) => {
    const edit = createInlineEdit<InlineNameState>(context, {
      key: "editing",
      value: (id) => context.options().value?.(id) ?? "",
      commit: (id, text) => context.options().commit?.(id, text) ?? false,
    });
    let requested: string | null = null;
    let editing: string | null = null;
    let following = false;

    // Follows the `editing` option into the edit, and reports where the edit goes.
    function follow() {
      if (following) return;
      following = true;
      try {
        const state = context.store.get();
        if (state.requested !== requested) {
          requested = state.requested;
          if (requested === null) edit.cancel();
          else if (requested !== state.editing) edit.start(requested);
        }
        // An edit that couldn't start reports that it ended.
        const next = context.store.get().editing;
        if (next !== editing) {
          editing = next;
          context.options().onEditingChange?.(next);
        } else if (requested !== null && next === null) {
          context.options().onEditingChange?.(null);
        }
      } finally {
        following = false;
      }
    }

    context.onDestroy(context.store.subscribe(follow));
    follow();
    return { edit };
  },
  slots: (slot) => ({
    input: slot<{ value: string }>({
      props: { value: "string" },
      present: (state, { props }) => state.editing === props.value,
      attrs: () => ({
        type: "text",
        autocomplete: "off",
        spellcheck: "false",
        "aria-label": "Name",
      }),
      // A tree item handles keys and presses from anything inside it, so the
      // editor keeps its own from reaching the row.
      on: {
        keydown: (event, { api }) => {
          api.edit.inputKeydown(event);
          event.stopPropagation();
        },
        focusout: (event, { api }) => {
          if (!api.edit.end("focus-out", event)) api.edit.cancel();
        },
        pointerdown: (event) => event.stopPropagation(),
        click: (event) => event.stopPropagation(),
        dblclick: (event) => event.stopPropagation(),
        contextmenu: (event) => event.stopPropagation(),
      },
      bind: (el, { api }) => api.edit.bindInput(el as HTMLInputElement),
    }),
  }),
});

const { Root: InlineName, Input: InlineNameInput } = createParts(inlineName, {
  input: "input",
});

export { InlineName, InlineNameInput };
