import {
  createChange,
  definePrimitive,
  idPart,
  type ChangeDetails,
} from "@ui-sdk/core";

export type SidebarExpandedChangeReason =
  | "pointer-enter"
  | "pointer-leave"
  | "focus-in"
  | "focus-out"
  | "hold"
  | "release"
  | "imperative";

export type SidebarOptions = {
  onNavigate?: () => void;
  collapsible?: boolean;
  expanded?: boolean;
  defaultExpanded?: boolean;
  onExpandedChange?: (
    expanded: boolean,
    details: ChangeDetails<SidebarExpandedChangeReason>,
  ) => void;
};

type SidebarState = {
  collapsible: boolean;
  expanded: boolean;
  pointer: boolean;
  focus: boolean;
  held: boolean;
};

const collapsedAttrs = (state: SidebarState) => ({
  "data-collapsed": state.expanded ? undefined : "",
});

function groupLabelId(id: string, key: string) {
  return `${id}-group-${idPart(key)}-label`;
}

export const sidebar = definePrimitive({
  name: "sidebar",
  options: {
    onNavigate: "callback",
    collapsible: "boolean",
    expanded: "boolean",
    defaultExpanded: "boolean",
    onExpandedChange: "callback",
  },
  controlled: ["expanded"],
  state: (options: SidebarOptions): SidebarState => ({
    collapsible: options.collapsible ?? false,
    expanded:
      options.expanded ?? options.defaultExpanded ?? !options.collapsible,
    pointer: false,
    focus: false,
    held: false,
  }),
  sync: (options) => ({
    collapsible: options.collapsible ?? false,
    ...(options.expanded === undefined ? {} : { expanded: options.expanded }),
  }),
  api: (context) => {
    const change = createChange(context);

    function update(
      patch: Partial<Pick<SidebarState, "pointer" | "focus" | "held">>,
      reason: SidebarExpandedChangeReason,
      event?: Event,
    ) {
      context.store.set(patch);
      const state = context.store.get();
      const next =
        !state.collapsible || state.pointer || state.focus || state.held;
      if (next !== state.expanded) change("expanded", next, { reason, event });
    }

    context.onOptions((options) => {
      if (options.expanded === undefined) update({}, "imperative");
    });

    return {
      navigate: () => context.options().onNavigate?.(),
      enter: (event: Event) =>
        update({ pointer: true }, "pointer-enter", event),
      leave: (event: Event) =>
        update({ pointer: false }, "pointer-leave", event),
      focusIn: (event: FocusEvent) => {
        // Only keyboard focus opens it: a click leaves focus behind on the link.
        const visible =
          event.target instanceof Element &&
          event.target.matches(":focus-visible");
        update({ focus: visible }, "focus-in", event);
      },
      focusOut: (event: FocusEvent, el: HTMLElement) => {
        if (el.contains(event.relatedTarget as Node | null)) return;
        update({ focus: false }, "focus-out", event);
      },
      hold: (held: boolean) => update({ held }, held ? "hold" : "release"),
      setExpanded: (expanded: boolean) =>
        change("expanded", expanded, { reason: "imperative" }),
    };
  },
  slots: (slot) => ({
    root: slot({
      role: "navigation",
      attrs: (state) => ({
        "data-state": state.expanded ? "expanded" : "collapsed",
        "data-collapsible": state.collapsible ? "" : undefined,
        ...collapsedAttrs(state),
      }),
      on: {
        pointerenter: (event, { api }) => api.enter(event),
        pointerleave: (event, { api }) => api.leave(event),
        focusin: (event, { api }) => api.focusIn(event),
        focusout: (event, { api, el }) => {
          if (el) api.focusOut(event, el);
        },
      },
    }),
    header: slot({ attrs: collapsedAttrs }),
    content: slot({ attrs: collapsedAttrs }),
    footer: slot({ attrs: collapsedAttrs }),
    group: slot<{ value: string }>({
      role: "group",
      props: { value: "string" },
      attrs: (_state, part) => ({
        "aria-labelledby": groupLabelId(part.id, part.key),
      }),
    }),
    "group-label": slot<{ value?: string }>({
      props: { value: { kind: "string", from: "group", required: true } },
      attrs: (state, part) => ({
        id: groupLabelId(part.id, part.key),
        ...collapsedAttrs(state),
      }),
    }),
    "group-content": slot({ attrs: collapsedAttrs }),
    "menu-sub": slot({ attrs: collapsedAttrs }),
    "menu-sub-item": slot({ attrs: collapsedAttrs }),
    "menu-badge": slot({ attrs: collapsedAttrs }),
    list: slot({ attrs: collapsedAttrs }),
    item: slot({ attrs: collapsedAttrs }),
    link: slot<{ current?: boolean }, { current: boolean; collapsed: boolean }>(
      {
        props: { current: "boolean" },
        on: {
          click: (event, { api }) => {
            if (
              !event.metaKey &&
              !event.ctrlKey &&
              !event.shiftKey &&
              !event.altKey
            )
              api.navigate();
          },
        },
        state: (state, part) => ({
          current: part.props.current ?? false,
          collapsed: !state.expanded,
        }),
        attrs: (state, part) => ({
          "aria-current": part.props.current ? "page" : undefined,
          "data-current": part.props.current ? "" : undefined,
          ...collapsedAttrs(state),
        }),
      },
    ),
    label: slot({ attrs: collapsedAttrs }),
  }),
  agent: { actions: ["setExpanded"] },
});
