import {
  createController,
  createInlineEdit,
  definePrimitive,
} from "@ui-sdk/core";
import { createParts } from "@ui-sdk/solid/primitive";

export type InlineNameController = {
  start: (id: string) => boolean;
  cancel: () => void;
};

type InlineNameOptions = {
  value?: (id: string) => string;
  commit?: (id: string, text: string) => boolean;
  onEnd?: (id: string) => void;
  controller?: InlineNameController;
};

type InlineNameState = { editing: string | null };

export function createInlineNameController() {
  return createController<InlineNameController>();
}

const inlineName = definePrimitive({
  name: "inline-name",
  options: {
    value: "value",
    commit: "action",
    onEnd: "callback",
    controller: "value",
  },
  state: (_options: InlineNameOptions): InlineNameState => ({ editing: null }),
  api: (context) => {
    const edit = createInlineEdit<InlineNameState>(context, {
      key: "editing",
      value: (id) => context.options().value?.(id) ?? "",
      commit: (id, text) => context.options().commit?.(id, text) ?? false,
    });
    let editing: string | null = null;
    context.onDestroy(
      context.store.subscribe(() => {
        const next = context.store.get().editing;
        if (editing !== null && next !== editing)
          context.options().onEnd?.(editing);
        editing = next;
      }),
    );
    return {
      edit,
      start: (id: string) => edit.start(id),
      cancel: () => edit.cancel(),
    };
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
