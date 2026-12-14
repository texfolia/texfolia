import {
  bindDrag,
  bindDragPreview,
  createChange,
  createLasso,
  definePrimitive,
  dragThreshold,
  live,
  type ChangeDetails,
  type DragPreview,
  type LassoDraft,
} from "@ui-sdk/core";
import { createParts } from "@ui-sdk/solid/primitive";

export type ProjectFilesSelectionReason =
  | "lasso"
  | "outside-press"
  | "imperative";

export type ProjectFilesDrag = { ids: string[]; target?: string };

export type ProjectFilesSelectionOptions = {
  /** The selected node ids, shared with the tree's own selection. */
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (
    value: string[],
    details: ChangeDetails<ProjectFilesSelectionReason>,
  ) => void;
  dragSource?: (
    id: string,
    event: PointerEvent,
    label: HTMLElement,
  ) => { ids: string[]; preview: boolean } | undefined;
  dropFolderAt?: (x: number, y: number, ids: string[]) => string | undefined;
  onDragChange?: (drag: ProjectFilesDrag | undefined) => void;
  onMove?: (ids: string[], parentId: string) => void;
  /** Whether an id may be selected by lasso or through the API. */
  selectable?: (id: string) => boolean;
};

type ProjectFilesSelectionState = {
  value: string[];
  lasso: LassoDraft | null;
};

// Rows belong to the tree: a press on one selects or drags it, and a press
// on the space around them draws a rectangle.
const rowSelector = '[data-slot="tree-label"]';

function rowAt(target: EventTarget | null) {
  return target instanceof Element
    ? target.closest<HTMLElement>(rowSelector)
    : null;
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
    dragSource: "action",
    dropFolderAt: "action",
    onDragChange: "callback",
    onMove: "callback",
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
    const selectable = (id: string) =>
      context.options().selectable?.(id) ?? true;
    let stopDrag: (() => void) | undefined;
    context.onDestroy(() => stopDrag?.());

    function startDrag(event: PointerEvent, label: HTMLElement) {
      const id = label.dataset.nodeId;
      if (!id) return;
      stopDrag?.();
      const source = context.options().dragSource?.(id, event, label);
      if (!source) return;
      const { ids, preview } = source;
      let copy: DragPreview | undefined;
      let target: string | undefined;
      const release = bindDrag(label, event, {
        threshold: dragThreshold,
        cancelOnEscape: true,
        onStart: () => {
          if (preview)
            copy = bindDragPreview(label, {
              x: event.clientX,
              y: event.clientY,
            });
          context.options().onDragChange?.({ ids });
        },
        onMove: ({ x, y }) => {
          copy?.move(x, y);
          const next = context.options().dropFolderAt?.(x, y, ids);
          if (next === target) return;
          target = next;
          context.options().onDragChange?.({ ids, target });
        },
        onEnd: (_, canceled) => {
          stopDrag?.();
          if (!canceled && target) context.options().onMove?.(ids, target);
        },
      });
      stopDrag = () => {
        stopDrag = undefined;
        release();
        copy?.remove();
        context.options().onDragChange?.(undefined);
      };
    }

    const lasso = createLasso<ProjectFilesSelectionState>(context, {
      slot: "item",
      draft: "lasso",
      selected: () => context.store.get().value,
      set: (keys, details) => change("value", keys, details),
      selectable,
      message: (count) => `${count} ${count === 1 ? "item" : "items"} selected`,
    });

    return {
      lasso,
      startDrag,
      clear(event?: Event) {
        if (context.store.get().value.length === 0) return false;
        return change("value", [], {
          reason: event ? "outside-press" : "imperative",
          event,
        });
      },
      setValue: (value: string[]) =>
        change("value", [...new Set(value)].filter(selectable), {
          reason: "imperative",
        }),
    };
  },
  slots: (slot) => ({
    root: slot({
      on: {
        pointerdown: (event, { el, api }) => {
          if (!el || event.button !== 0) return;
          const row = rowAt(event.target);
          if (row) api.startDrag(event, row);
          else api.lasso.pointerdown(event, el);
        },
        click: (event, { api }) => {
          if (
            !rowAt(event.target) &&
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
  agent: { actions: ["setValue", "clear"] },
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
