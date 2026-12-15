import {
  announce,
  createChange,
  createRovingFocus,
  definePrimitive,
  type ChangeDetails,
} from "@ui-sdk/core";

export type PresenceFollowReason =
  | "item-press"
  | "escape-key"
  | "local-input"
  | "left"
  | "imperative";

export type PresencePerson = { value: string; label: string };

export type PresenceOptions = {
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (
    value: string | null,
    details: ChangeDetails<PresenceFollowReason>,
  ) => void;
  people?: readonly PresencePerson[];
};

type PresenceState = {
  value: string | null;
  focused: string | null;
  people: readonly PresencePerson[];
};

const typing = (event: KeyboardEvent) =>
  event.key !== "Escape" &&
  !["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(event.key);

/**
 * Who else is in the project, and following one of them: the followed pane
 * goes where they go, and taking a step yourself, or Escape, stops it.
 */
export const presence = definePrimitive({
  name: "presence",
  options: {
    value: "value",
    defaultValue: "value",
    onValueChange: "callback",
    people: "value",
  },
  controlled: ["value"],
  state: (options: PresenceOptions): PresenceState => ({
    value: options.value ?? options.defaultValue ?? null,
    focused: null,
    people: options.people ?? [],
  }),
  sync: (options) => ({
    people: options.people ?? [],
    ...(options.value === undefined ? {} : { value: options.value }),
  }),
  api: (context) => {
    const change = createChange(context);
    const roving = createRovingFocus(context, {
      slot: "person",
      key: "focused",
      remember: true,
      orientation: () => "horizontal",
      loop: () => false,
    });
    const labelOf = (value: string | null) =>
      context.store.get().people.find((person) => person.value === value)
        ?.label;
    const set = (
      value: string | null,
      reason: PresenceFollowReason,
      event?: Event,
    ) => {
      const previous = context.store.get().value;
      if (previous === value) return true;
      const changed = change("value", value, { reason, event });
      if (changed) {
        const name = labelOf(value) ?? labelOf(previous);
        if (name)
          announce(value ? `Following ${name}` : `Stopped following ${name}`);
      }
      return changed;
    };
    context.onOptions((options) => {
      const value = context.store.get().value;
      if (value && !options.people?.some((person) => person.value === value))
        set(null, "left");
    });
    return {
      roving,
      people: () => context.store.get().people,
      follow: (person: string) => {
        const people = context.store.get().people;
        const wanted = person.trim().toLocaleLowerCase();
        const match = people.find(
          (item) =>
            item.value === person || item.label.toLocaleLowerCase() === wanted,
        );
        if (!match)
          throw new Error(
            `No one named "${person}" is here. People: ${
              people.map((item) => item.label).join(", ") || "nobody else"
            }.`,
          );
        return set(match.value, "imperative");
      },
      unfollow: () => set(null, "imperative"),
      setValue: (value: string | null) => set(value, "imperative"),
      toggle: (person: string, event?: Event) =>
        set(
          context.store.get().value === person ? null : person,
          "item-press",
          event,
        ),
      stop: (reason: PresenceFollowReason, event?: Event) =>
        set(null, reason, event),
    };
  },
  slots: (slot) => ({
    root: slot<object, { following: string | null }>({
      state: (state) => ({ following: state.value }),
    }),
    list: slot<object, { following: string | null }>({
      role: "group",
      state: (state) => ({ following: state.value }),
      attrs: (state) => ({
        "data-following": state.value ? "" : undefined,
      }),
    }),
    person: slot<{ value: string }, { following: boolean }>({
      role: "button",
      focus: "roving",
      props: { value: "string" },
      state: (state, part) => ({ following: state.value === part.key }),
      attrs: (state, part) => ({
        type: "button",
        "aria-pressed": String(state.value === part.key),
        tabindex: part.api.roving.tabIndex(state, part),
        "data-following": state.value === part.key ? "" : undefined,
      }),
      press: ({ api, key }, event) => api.toggle(key, event),
      on: {
        keydown: (event, { el, api }) => {
          if (el) api.roving.keydown(event, el);
        },
      },
      bind: (el, part) => part.api.roving.bind(el, part),
    }),
    scope: slot<object, { following: string | null }>({
      state: (state) => ({ following: state.value }),
      attrs: (state) => ({
        "data-following": state.value ? "" : undefined,
      }),
      bind: (el, part) => {
        const stop = (reason: PresenceFollowReason) => (event: Event) => {
          if (!part.store.get().value) return;
          if (event instanceof KeyboardEvent) {
            if (event.key === "Escape") {
              event.preventDefault();
              part.api.stop("escape-key", event);
              return;
            }
            if (!typing(event)) return;
          }
          part.api.stop(reason, event);
        };
        const keydown = stop("local-input");
        const pointerdown = stop("local-input");
        const wheel = stop("local-input");
        el.addEventListener("keydown", keydown, true);
        el.addEventListener("pointerdown", pointerdown, true);
        el.addEventListener("wheel", wheel, { capture: true, passive: true });
        return () => {
          el.removeEventListener("keydown", keydown, true);
          el.removeEventListener("pointerdown", pointerdown, true);
          el.removeEventListener("wheel", wheel, true);
        };
      },
    }),
  }),
  agent: {
    actions: ["follow", "unfollow"],
    items: (api) => api.people(),
    shown: (state) => state.people.length > 0,
  },
});
