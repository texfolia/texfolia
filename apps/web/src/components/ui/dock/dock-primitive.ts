import {
  announce,
  bindDrag,
  bindDragPreview,
  createChange,
  definePrimitive,
  type DragPreview,
  dragThreshold,
} from "@ui-sdk/core";

import {
  createEmptyDockLayout,
  listDockDropTargets,
  normalizeDockLayout,
} from "./layout.ts";
import {
  activateDockGroup,
  activateDockPanel,
  addDockPanel,
  closeDockEmptyPane,
  keepDockPanel,
  moveDockPanel,
  removeDockPanel,
  resizeDockSplit,
  setDockPanelTitle,
  setGroupActiveTab,
  splitDockPanel,
  toggleDockPanel,
} from "./operations.ts";
import type {
  DockChangeReason,
  DockDropTarget,
  DockDropZone,
  DockLayout,
  DockOptions,
  DockPanel,
  DockSplitDirection,
  OpenDockPanelOptions,
} from "./types.ts";

/** The event a drag source outside the dock sends to drag a panel into it. */
const panelDragEvent = "dock:panel-drag";

type PanelDragDetail = { panel: DockPanel; event: PointerEvent };

/**
 * Drags a panel into the dock from outside it, such as a file from a tree.
 * The dock opens the panel where it's dropped, or moves it when it's open.
 */
export function startDockPanelDrag(
  el: HTMLElement,
  panel: DockPanel,
  event: PointerEvent,
) {
  el.dispatchEvent(
    new CustomEvent<PanelDragDetail>(panelDragEvent, {
      bubbles: true,
      detail: { panel, event },
    }),
  );
}

/** The drop target that stands for the whole dock while it has no groups. */
export const emptyDockTarget = "dock-empty";

function hitTestDropZone(
  rect: DOMRect,
  x: number,
  y: number,
  hasTabBar = true,
): DockDropZone {
  if (rect.width <= 0 || rect.height <= 0) return "center";
  const relX = (x - rect.left) / rect.width;
  const relY = (y - rect.top) / rect.height;
  // Keep the header strip (top 40px) as a tab-bar drop zone so dropping onto tabs merges into the group.
  if (hasTabBar && y - rect.top <= 40) return "center";
  const edge = 0.25;
  const distances: { zone: DockDropZone; dist: number }[] = [
    { zone: "left", dist: relX },
    { zone: "right", dist: 1 - relX },
    { zone: "top", dist: relY },
    { zone: "bottom", dist: 1 - relY },
  ];
  distances.sort((a, b) => a.dist - b.dist);
  return distances[0]!.dist < edge ? distances[0]!.zone : "center";
}

export const dock = definePrimitive({
  name: "dock",
  options: {
    layout: "value",
    defaultLayout: "value",
    externalTargets: "action",
    onLayoutChange: "callback",
  },
  controlled: ["layout"],
  state: (options: DockOptions) => ({
    layout: normalizeDockLayout(
      options.layout ?? options.defaultLayout ?? createEmptyDockLayout(),
    ),
    draggingPanelId: null as string | null,
    dropTarget: null as DockDropTarget | null,
  }),
  sync: (options) =>
    options.layout === undefined
      ? {}
      : { layout: normalizeDockLayout(options.layout) },
  api: (context) => {
    const change = createChange(context);
    let stopDrag: (() => void) | undefined;
    context.onDestroy(() => stopDrag?.());

    function commitLayout(
      next: DockLayout,
      reason: DockChangeReason,
      event?: Event,
    ) {
      const prev = context.store.get().layout;
      if (next === prev) return;
      change("layout", next, { reason, event });
    }

    function openPanel(panel: DockPanel, options?: OpenDockPanelOptions) {
      const next = addDockPanel(context.store.get().layout, panel, options);
      commitLayout(next, "open");
    }

    function togglePanel(panel: DockPanel, options?: OpenDockPanelOptions) {
      const exists = Boolean(context.store.get().layout.panels[panel.id]);
      const next = toggleDockPanel(context.store.get().layout, panel, options);
      commitLayout(next, exists ? "close" : "open");
    }

    function keepPanel(panelId: string, event?: Event) {
      const next = keepDockPanel(context.store.get().layout, panelId);
      commitLayout(next, "activate", event);
    }

    function closePanel(panelId: string, event?: Event) {
      const next = removeDockPanel(context.store.get().layout, panelId);
      commitLayout(next, "close", event);
    }

    function activatePanel(panelId: string, event?: Event) {
      const next = activateDockPanel(context.store.get().layout, panelId);
      commitLayout(next, "activate", event);
    }

    function selectGroupTab(groupId: string, panelId: string, event?: Event) {
      const next = setGroupActiveTab(
        context.store.get().layout,
        groupId,
        panelId,
      );
      commitLayout(next, "activate", event);
    }

    function activateGroup(groupId: string, event?: Event) {
      const next = activateDockGroup(context.store.get().layout, groupId);
      commitLayout(next, "activate", event);
    }

    function movePanel(
      panelId: string,
      targetGroupId: string,
      zone: DockDropZone,
      index?: number,
      event?: Event,
    ) {
      const next = moveDockPanel(
        context.store.get().layout,
        panelId,
        targetGroupId,
        zone,
        index,
      );
      commitLayout(next, "move", event);
    }

    function splitPanel(
      panelId: string,
      direction: DockSplitDirection,
      event?: Event,
    ) {
      const next = splitDockPanel(
        context.store.get().layout,
        panelId,
        direction,
      );
      commitLayout(next, "split", event);
    }

    function resizeSplit(splitId: string, sizes: number[], event?: Event) {
      const next = resizeDockSplit(context.store.get().layout, splitId, sizes);
      commitLayout(next, "resize", event);
    }

    function setPanelTitle(panelId: string, title: string) {
      const next = setDockPanelTitle(
        context.store.get().layout,
        panelId,
        title,
      );
      commitLayout(next, "rename");
    }

    function restoreLayout(layout: DockLayout) {
      commitLayout(normalizeDockLayout(layout), "restore");
    }

    function clear() {
      commitLayout(createEmptyDockLayout(), "imperative");
    }

    // Drags a panel, by its tab or from a panel source, and drops it on a group or one of its edges.
    function startDrag(
      panel: DockPanel,
      event: PointerEvent,
      el: HTMLElement,
      drop: (target: DockDropTarget, endEvent: Event) => void,
      ignoreGroupId?: string,
    ) {
      if (event.button !== 0) return;
      stopDrag?.();
      const { id: panelId } = panel;
      let external: ReturnType<NonNullable<DockOptions["externalTargets"]>>;
      let preview: DragPreview | undefined;
      const doc = el.ownerDocument;
      // A drag crosses editors and panels, so text under the pointer stays unselected.
      const blockSelection = (selectEvent: Event) =>
        selectEvent.preventDefault();
      const release = bindDrag(el, event, {
        threshold: dragThreshold,
        cancelOnEscape: true,
        onStart: () => {
          external = context.options().externalTargets?.(panel, el);
          doc.getSelection()?.removeAllRanges();
          doc.addEventListener("selectstart", blockSelection, true);
          preview = bindDragPreview(el, { x: event.clientX, y: event.clientY });
        },
        onMove: ({ x, y }) => {
          preview?.move(x, y);
          const current = context.store.get();
          let hit: DockDropTarget | null = null;
          external?.move(x, y);
          for (const target of external
            ? []
            : listDockDropTargets(current.layout.root)) {
            if (target.id === ignoreGroupId) continue;
            const groupEl = context.element("group", target.id);
            if (!groupEl) continue;
            const rect = groupEl.getBoundingClientRect();
            if (
              x >= rect.left &&
              x <= rect.right &&
              y >= rect.top &&
              y <= rect.bottom
            ) {
              hit = {
                groupId: target.id,
                zone: hitTestDropZone(rect, x, y, target.type === "group"),
              };
              break;
            }
          }
          const rootEl = context.element("root");
          if (!external && !hit && current.layout.root === null && rootEl) {
            const rect = rootEl.getBoundingClientRect();
            if (
              x >= rect.left &&
              x <= rect.right &&
              y >= rect.top &&
              y <= rect.bottom
            )
              hit = {
                groupId: emptyDockTarget,
                zone: hitTestDropZone(rect, x, y, false),
              };
          }
          if (
            current.draggingPanelId !== panelId ||
            current.dropTarget?.groupId !== hit?.groupId ||
            current.dropTarget?.zone !== hit?.zone
          ) {
            context.store.set({ draggingPanelId: panelId, dropTarget: hit });
          }
        },
        onEnd: (endEvent, canceled) => {
          const target = context.store.get().dropTarget;
          context.store.set({ draggingPanelId: null, dropTarget: null });
          external?.end(!canceled);
          external = undefined;
          stopDrag?.();
          if (!canceled && target) drop(target, endEvent);
        },
      });
      stopDrag = () => {
        external?.end(false);
        release();
        doc.removeEventListener("selectstart", blockSelection, true);
        preview?.remove();
        stopDrag = undefined;
      };
    }

    function announceDrop(title: string, zone: DockDropZone, verb: string) {
      announce(
        zone === "center"
          ? `${verb} ${title}`
          : `Split ${title} to the ${zone}`,
      );
    }

    function startTabDrag(
      panelId: string,
      event: PointerEvent,
      el: HTMLElement,
    ) {
      if (
        event.target instanceof Element &&
        event.target.closest("[data-dock-no-drag]")
      ) {
        return;
      }
      const panel = context.store.get().layout.panels[panelId];
      if (!panel) return;
      startDrag(panel, event, el, (target, endEvent) => {
        movePanel(panelId, target.groupId, target.zone, undefined, endEvent);
        announceDrop(panel.title, target.zone, "Moved");
      });
    }

    function startPanelDrag(
      panel: DockPanel,
      event: PointerEvent,
      el: HTMLElement,
    ) {
      const sourceGroupId = listDockDropTargets(
        context.store.get().layout.root,
      ).find((target) => context.element("group", target.id)?.contains(el))?.id;
      startDrag(
        panel,
        event,
        el,
        (target, endEvent) => {
          if (context.store.get().layout.panels[panel.id]) {
            movePanel(
              panel.id,
              target.groupId,
              target.zone,
              undefined,
              endEvent,
            );
          } else {
            openPanel(panel, {
              groupId:
                target.groupId === emptyDockTarget ? undefined : target.groupId,
              position: target.zone,
            });
          }
          announceDrop(panel.title, target.zone, "Opened");
        },
        sourceGroupId,
      );
    }

    return {
      openPanel,
      togglePanel,
      keepPanel,
      closePanel,
      closeEmptyPane: (id: string) =>
        commitLayout(
          closeDockEmptyPane(context.store.get().layout, id),
          "close",
        ),
      activatePanel,
      selectGroupTab,
      activateGroup,
      movePanel,
      splitPanel,
      resizeSplit,
      setPanelTitle,
      restoreLayout,
      clear,
      startTabDrag,
      startPanelDrag,
      getLayout: () => context.store.get().layout,
      getPanel: (panelId: string) => context.store.get().layout.panels[panelId],
      getActivePanel: () => {
        const { layout } = context.store.get();
        return layout.activePanelId
          ? layout.panels[layout.activePanelId]
          : undefined;
      },
      getPanels: () => Object.values(context.store.get().layout.panels),
    };
  },
  slots: (slot) => ({
    root: slot({
      role: "region",
      keys: {
        none: "Tabs and resizable handles inside the dock own keyboard navigation.",
      },
      // Drag sources outside the dock reach it through the document.
      bind: (el, { api }) => {
        const doc = el.ownerDocument;
        const onDrag = (event: Event) => {
          const { detail, target } = event as CustomEvent<PanelDragDetail>;
          if (target instanceof HTMLElement)
            api.startPanelDrag(detail.panel, detail.event, target);
        };
        doc.addEventListener(panelDragEvent, onDrag);
        return () => doc.removeEventListener(panelDragEvent, onDrag);
      },
      attrs: (state) => ({
        "data-dragging": state.draggingPanelId ? "" : undefined,
        "data-empty": state.layout.root === null ? "" : undefined,
      }),
      state: (state) => ({
        dragging: state.draggingPanelId !== null,
        empty: state.layout.root === null,
      }),
    }),
    group: slot<
      { value: string },
      { active: boolean; dropZone: DockDropZone | null }
    >({
      props: { value: "string" },
      attrs: (state, part) => ({
        "data-active": state.layout.activeGroupId === part.key ? "" : undefined,
        "data-drop-zone":
          state.dropTarget?.groupId === part.key
            ? state.dropTarget.zone
            : undefined,
      }),
      state: (state, part) => ({
        active: state.layout.activeGroupId === part.key,
        dropZone:
          state.dropTarget?.groupId === part.key ? state.dropTarget.zone : null,
      }),
      // A panel may be a portal, whose events React sends past the group.
      bind: (el, part) => {
        const activate = (event: Event) =>
          part.api.activateGroup(part.key, event);
        el.addEventListener("focusin", activate);
        el.addEventListener("pointerdown", activate);
        return () => {
          el.removeEventListener("focusin", activate);
          el.removeEventListener("pointerdown", activate);
        };
      },
    }),
    "tab-drag": slot<{ value: string }, { dragging: boolean }>({
      props: { value: "string" },
      attrs: (state, part) => ({
        "data-dragging": state.draggingPanelId === part.key ? "" : undefined,
      }),
      state: (state, part) => ({
        dragging: state.draggingPanelId === part.key,
      }),
      on: {
        pointerdown: (event, { el, key, api }) => {
          if (el) api.startTabDrag(key, event, el);
        },
      },
    }),
    "drop-overlay": slot<{ value: string }, { zone: DockDropZone | null }>({
      props: { value: "string" },
      present: (state, part) => state.dropTarget?.groupId === part.key,
      attrs: (state, part) => ({
        "aria-hidden": "true",
        "data-zone":
          state.dropTarget?.groupId === part.key
            ? state.dropTarget.zone
            : undefined,
      }),
      state: (state, part) => ({
        zone:
          state.dropTarget?.groupId === part.key ? state.dropTarget.zone : null,
      }),
    }),
  }),
  agent: {
    actions: ["activatePanel", "closePanel", "splitPanel", "movePanel"],
    items: (api) =>
      api.getPanels().map((panel) => ({
        value: panel.id,
        label: panel.title,
      })),
    reveals: true,
  },
});
