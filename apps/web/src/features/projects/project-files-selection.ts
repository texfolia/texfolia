import {
  createChange,
  createLasso,
  definePrimitive,
  live,
  type ChangeDetails,
  type LassoDraft,
} from "@ui-sdk/core";
import { createParts } from "@ui-sdk/solid/primitive";

export type ProjectFilesSelectionReason = "lasso" | "outside-press";

export type ProjectFilesSelectionOptions = {
  /** The selected node ids, shared with the tree's own selection. */
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (
    value: string[],
    details: ChangeDetails<ProjectFilesSelectionReason>,
  ) => void;
  /** Whether an id can be lassoed. Defaults to every id. */
  selectable?: (id: string) => boolean;
};

type ProjectFilesSelectionState = {
  value: string[];
  lasso: LassoDraft | null;
};

// Rows belong to the tree: a press on one selects or drags it, and a press
// on the space around them draws a rectangle.
const rowSelector = '[data-slot="tree-label"]';

function onRow(target: EventTarget | null) {
  return target instanceof Element && target.closest(rowSelector) !== null;
}

/**
 * The surface around the project tree. Dragging across its empty space
 * selects the rows the rectangle touches, through `createLasso`; Shift adds
 * them to the selection. Clicking empty space clears it.
 */
export const projectFilesSelection = definePrimitive({
  name: "project-files-selection",
  options: {
    value: "value",
    defaultValue: "value",
    onValueChange: "callback",
    selectable: "value",
  },
  controlled: ["value"],
  live: ["lasso"],
  state: (
    options: ProjectFilesSelectionOptions,
  ): ProjectFilesSelectionState => ({
    value: options.value ?? options.defaultValue ?? [],
    lasso: null,
  }),
  sync: (options) =>
    options.value === undefined ? {} : { value: options.value },
  api: (context) => {
    const change = createChange(context);
    const lasso = createLasso<ProjectFilesSelectionState>(context, {
      slot: "item",
      draft: "lasso",
      selected: () => context.store.get().value,
      set: (keys, details) => change("value", keys, details),
      selectable: (id) => context.options().selectable?.(id) ?? true,
      message: (count) => `${count} ${count === 1 ? "item" : "items"} selected`,
    });

    return {
      lasso,
      clear(event?: Event) {
        if (context.store.get().value.length === 0) return false;
        return change("value", [], { reason: "outside-press", event });
      },
      setValue: (value: string[]) =>
        change("value", value, { reason: "lasso" }),
    };
  },
  slots: (slot) => ({
    root: slot({
      attrs: () => ({ style: "position:relative" }),
      on: {
        pointerdown: (event, { el, api }) => {
          if (el && event.button === 0 && !onRow(event.target))
            api.lasso.pointerdown(event, el);
        },
        click: (event, { api }) => {
          if (
            !onRow(event.target) &&
            !event.shiftKey &&
            !event.metaKey &&
            !event.ctrlKey
          )
            api.clear(event);
        },
      },
    }),
    // A box inside each row, measured when a rectangle starts.
    item: slot<{ value: string }>({
      props: { value: "string" },
      live: live((state, { key, api }) => ({
        "data-lassoed": api.lasso.touches(state, key) ? "" : undefined,
      })),
    }),
    lasso: slot({
      attrs: () => ({ "aria-hidden": "true" }),
      live: live((state, { api }) => ({ style: api.lasso.style(state) })),
    }),
  }),
  agent: { actions: ["setValue"] },
});

export const {
  Root: ProjectFilesSelection,
  Item: ProjectFilesSelectionItem,
  Lasso: ProjectFilesSelectionLasso,
} = createParts(projectFilesSelection, {
  root: "div",
  item: "span",
  lasso: "div",
});
