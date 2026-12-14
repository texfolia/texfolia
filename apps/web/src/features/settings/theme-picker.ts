import {
  createChange,
  createPreview,
  createRovingFocus,
  definePrimitive,
  type ChangeDetails,
  type PreviewReason,
} from "@ui-sdk/core";

export type ThemePickerValueChangeReason = "item-press" | "imperative";

export type ThemePickerOptions = {
  value?: string;
  defaultValue?: string;
  onValueChange?: (
    value: string,
    details: ChangeDetails<ThemePickerValueChangeReason>,
  ) => void;
  onPreviewChange?: (
    preview: string | null,
    details: ChangeDetails<PreviewReason>,
  ) => void;
  labels?: Readonly<Record<string, string>>;
};

type ThemePickerState = {
  value: string;
  preview: string | null;
  focused: string | null;
};

export const themePicker = definePrimitive({
  name: "theme-picker",
  options: {
    value: "string",
    defaultValue: "string",
    onValueChange: "callback",
    onPreviewChange: "callback",
    labels: "value",
  },
  controlled: ["value"],
  state: (options: ThemePickerOptions): ThemePickerState => ({
    value: options.value ?? options.defaultValue ?? "",
    preview: null,
    focused: null,
  }),
  sync: (options) =>
    options.value === undefined ? {} : { value: options.value },
  api: (context) => {
    const change = createChange(context);
    const roving = createRovingFocus(context, {
      slot: "option",
      key: "focused",
      remember: false,
      preferred: (option) => option.key === context.store.get().value,
      claims: (state, option) => option.key === state.value,
      orientation: () => "vertical",
      loop: () => true,
    });
    const preview = createPreview(context, {
      key: "preview",
      slot: "option",
      value: () => context.store.get().value,
      choose: (key, details) => change("value", key, details),
      set: (value, details) => change("preview", value, details),
      label: (key) => context.options().labels?.[key] ?? key,
    });
    return {
      roving,
      preview,
      setValue: (value: string) =>
        change("value", value, { reason: "imperative" }),
    };
  },
  slots: (slot) => ({
    root: slot({
      role: "radiogroup",
      keys: { none: "Each theme handles its own keys." },
      on: {
        focusout: (event, { el, api }) => {
          if (
            api.preview.dragging() ||
            el?.contains(event.relatedTarget as Node | null)
          )
            return;
          api.preview.clear({ reason: "focus-out", event });
        },
      },
    }),
    option: slot<{ value: string }>({
      role: "radio",
      focus: "roving",
      props: { value: "string" },
      attrs: (state, part) => ({
        type: "button",
        "aria-checked": String(state.value === part.key),
        tabindex: part.api.roving.tabIndex(state, part),
        "data-checked": state.value === part.key ? "" : undefined,
        "data-previewing": state.preview === part.key ? "" : undefined,
      }),
      press: ({ api, key }, event) => {
        api.preview.choose(key, { event });
      },
      on: {
        pointerenter: (event, { api, key }) =>
          api.preview.show(key, { reason: "item-hover", event }),
        pointerleave: (event, { api }) =>
          api.preview.clear({ reason: "item-hover", event }),
        keydown: (event, { el, api, key }) => {
          if (!el || api.preview.keydown(event, key)) return;
          const moved = api.roving.keydown(event, el);
          if (moved)
            api.preview.show(moved.key, { reason: "list-navigation", event });
        },
      },
      bind: (el, part) => part.api.roving.bind(el, part),
    }),
  }),
  agent: { actions: ["setValue"] },
});
