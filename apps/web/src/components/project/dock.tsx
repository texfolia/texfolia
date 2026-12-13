import { Columns2, Rows2, X } from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import { Button } from "@ui-sdk/solid/button";
import { createParts, type PartProps } from "@ui-sdk/solid/primitive";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/solid/resizable";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import { createMemo, createSignal, For, omit, Show, untrack } from "solid-js";

import {
  createDockController,
  createEmptyDockLayout,
  dock,
  type DockDropZone,
  emptyDockTarget,
  normalizeDockLayout,
  type DockController,
  type DockGroupNode,
  type DockLayout,
  type DockNode,
  type DockOptions,
  type DockPanel,
  type DockSplitNode,
} from "./dock-primitive";

export {
  activateDockGroup,
  activateDockPanel,
  addDockPanel,
  createDockController,
  createEmptyDockLayout,
  dock,
  findDockGroup,
  findDockGroupByPanel,
  listDockGroups,
  moveDockPanel,
  normalizeDockLayout,
  removeDockPanel,
  resizeDockSplit,
  setDockPanelTitle,
  setGroupActiveTab,
  splitDockPanel,
  type DockChangeReason,
  type DockController,
  type DockDropTarget,
  type DockDropZone,
  type DockGroupNode,
  type DockLayout,
  type DockNode,
  type DockOptions,
  type DockOrientation,
  type DockPanel,
  type DockSplitDirection,
  type DockSplitNode,
  type OpenDockPanelOptions,
} from "./dock-primitive";

const {
  Root: DockRoot,
  Group: DockGroup,
  TabDrag: DockTabDrag,
  DropOverlay: DockDropOverlay,
} = createParts(dock, {
  root: "div",
  group: "div",
  "tab-drag": "div",
  "drop-overlay": "div",
});

export type DockProps = DockOptions &
  Omit<PartProps<"div">, "children"> & {
    renderPanel: (panel: DockPanel) => JSX.Element;
    empty?: JSX.Element;
  };

function findNodeById(node: DockNode | null, id: string): DockNode | undefined {
  if (!node) return undefined;
  if (node.id === id) return node;
  if (node.type === "split") {
    for (const child of node.children) {
      const found = findNodeById(child, id);
      if (found) return found;
    }
  }
  return undefined;
}

function dropOverlayClass(state: { zone: DockDropZone | null }) {
  const base =
    "bg-primary/15 pointer-events-none absolute z-20 transition-all duration-75";
  switch (state.zone) {
    case "left":
      return `${base} inset-y-0 left-0 w-1/2`;
    case "right":
      return `${base} inset-y-0 right-0 w-1/2`;
    case "top":
      return `${base} inset-x-0 top-0 h-1/2`;
    case "bottom":
      return `${base} inset-x-0 bottom-0 h-1/2`;
    default:
      return `${base} inset-0`;
  }
}

function DockGroupView(props: {
  controller: DockController;
  layout: () => DockLayout;
  group: () => DockGroupNode;
  renderPanel: (panel: DockPanel) => JSX.Element;
}) {
  const tabIds = createMemo(() => props.group().tabs);
  const activeTab = () => props.group().activeTab;
  const activePanel = () => {
    const id = activeTab();
    return id ? props.layout().panels[id] : undefined;
  };
  const canSplit = () => tabIds().length > 1;

  return (
    <DockGroup
      value={props.group().id}
      class="bg-background relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <Tabs
        class="flex h-full min-h-0 min-w-0 flex-1 flex-col"
        value={activeTab()}
        onValueChange={(next) => {
          if (next) {
            props.controller.selectGroupTab(props.group().id, next);
          }
        }}
      >
        <div class="border-border bg-muted flex h-9 shrink-0 items-stretch justify-between border-b select-none">
          <TabsList
            aria-label="Open tabs"
            class="flex min-w-0 flex-1 items-stretch overflow-x-auto border-b-0"
          >
            <For each={tabIds()}>
              {(panelId) => {
                const panel = () => props.layout().panels[panelId];
                const title = () => panel()?.title ?? panelId;
                return (
                  <DockTabDrag
                    value={panelId}
                    class="border-border inline-flex max-w-56 shrink-0 items-center border-r select-none data-dragging:opacity-50"
                  >
                    <TabsTab
                      value={panelId}
                      class="text-muted-foreground hover:text-foreground data-selected:bg-background data-selected:text-foreground mb-0 flex h-full min-w-0 flex-1 items-center gap-1.5 truncate border-b-2 border-transparent px-3 text-xs font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset"
                    >
                      <span class="truncate">{title()}</span>
                    </TabsTab>
                    <Button
                      data-dock-no-drag=""
                      aria-label={`Close ${title()}`}
                      class="text-muted-foreground hover:bg-background/80 hover:text-foreground mr-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border-0 bg-transparent p-0"
                      onClick={(event) => {
                        event.stopPropagation();
                        props.controller.closePanel(panelId);
                      }}
                    >
                      <X size={12} strokeWidth={1.5} aria-hidden="true" />
                    </Button>
                  </DockTabDrag>
                );
              }}
            </For>
          </TabsList>
          <Show when={canSplit() && activePanel()}>
            {(panel) => (
              <div class="border-border flex shrink-0 items-center gap-0.5 border-l px-1">
                <Button
                  aria-label={`Split ${panel().title} right`}
                  class="text-muted-foreground hover:bg-background/80 hover:text-foreground inline-flex h-6 w-6 items-center justify-center rounded-sm border-0 bg-transparent p-0"
                  onClick={() =>
                    props.controller.splitPanel(panel().id, "right")
                  }
                >
                  <Columns2 size={13} strokeWidth={1.5} aria-hidden="true" />
                </Button>
                <Button
                  aria-label={`Split ${panel().title} down`}
                  class="text-muted-foreground hover:bg-background/80 hover:text-foreground inline-flex h-6 w-6 items-center justify-center rounded-sm border-0 bg-transparent p-0"
                  onClick={() =>
                    props.controller.splitPanel(panel().id, "bottom")
                  }
                >
                  <Rows2 size={13} strokeWidth={1.5} aria-hidden="true" />
                </Button>
              </div>
            )}
          </Show>
        </div>
        <div class="relative min-h-0 flex-1 overflow-hidden">
          <For each={tabIds()}>
            {(panelId) => {
              const initialPanel = untrack(
                () => props.layout().panels[panelId],
              );
              return (
                <TabsPanel
                  value={panelId}
                  keepMounted
                  class="h-full min-h-0 w-full overflow-hidden pt-0"
                >
                  {initialPanel ? props.renderPanel(initialPanel) : null}
                </TabsPanel>
              );
            }}
          </For>
        </div>
      </Tabs>
      <DockDropOverlay value={props.group().id} class={dropOverlayClass} />
    </DockGroup>
  );
}

function DockSplitView(props: {
  controller: DockController;
  layout: () => DockLayout;
  split: () => DockSplitNode;
  renderPanel: (panel: DockPanel) => JSX.Element;
}) {
  const childIds = createMemo(() =>
    props.split().children.map((child) => child.id),
  );
  const orientation = () => props.split().orientation;

  return (
    <Resizable
      orientation={orientation()}
      layout={props.split().sizes}
      onLayoutChange={(sizes) =>
        props.controller.resizeSplit(props.split().id, sizes)
      }
      class="flex h-full min-h-0 w-full min-w-0 flex-1 rounded-none border-0 data-[orientation=vertical]:flex-col"
    >
      <For each={childIds()}>
        {(childId, index) => (
          <>
            <Show when={index() > 0}>
              <ResizableHandle
                aria-label={
                  orientation() === "horizontal"
                    ? "Resize columns"
                    : "Resize rows"
                }
                class="bg-border hover:bg-primary/50 data-dragging:bg-primary shrink-0 transition-colors data-[orientation=horizontal]:w-px data-[orientation=vertical]:h-px"
              />
            </Show>
            <ResizablePanel
              id={childId}
              minSize={15}
              class="flex min-h-0 min-w-0 overflow-hidden p-0"
            >
              <DockNodeView
                controller={props.controller}
                layout={props.layout}
                nodeId={childId}
                renderPanel={props.renderPanel}
              />
            </ResizablePanel>
          </>
        )}
      </For>
    </Resizable>
  );
}

function DockNodeView(props: {
  controller: DockController;
  layout: () => DockLayout;
  nodeId: string;
  renderPanel: (panel: DockPanel) => JSX.Element;
}) {
  const node = createMemo(() =>
    findNodeById(props.layout().root, props.nodeId),
  );

  return (
    <Show when={node()}>
      {(current) => (
        <Show
          when={current().type === "split"}
          fallback={
            <DockGroupView
              controller={props.controller}
              layout={props.layout}
              group={() => current() as DockGroupNode}
              renderPanel={props.renderPanel}
            />
          }
        >
          <DockSplitView
            controller={props.controller}
            layout={props.layout}
            split={() => current() as DockSplitNode}
            renderPanel={props.renderPanel}
          />
        </Show>
      )}
    </Show>
  );
}

export function Dock(props: DockProps) {
  const controller = props.controller ?? createDockController();
  const [uncontrolledLayout, setUncontrolledLayout] = createSignal<DockLayout>(
    normalizeDockLayout(
      props.layout ?? props.defaultLayout ?? createEmptyDockLayout(),
    ),
  );

  const layout = createMemo(() =>
    props.layout !== undefined
      ? normalizeDockLayout(props.layout)
      : uncontrolledLayout(),
  );

  const rest = omit(
    props,
    "layout",
    "defaultLayout",
    "onLayoutChange",
    "onActivePanelChange",
    "controller",
    "renderPanel",
    "empty",
    "class",
  );

  const rootId = createMemo(() => layout().root?.id);

  return (
    <DockRoot
      {...rest}
      layout={props.layout}
      defaultLayout={props.defaultLayout}
      controller={controller}
      onLayoutChange={(next, details) => {
        props.onLayoutChange?.(next, details);
        if (props.layout === undefined && !details.canceled) {
          setUncontrolledLayout(next);
        }
      }}
      onActivePanelChange={props.onActivePanelChange}
      class={(state) => {
        const extra =
          typeof props.class === "function" ? props.class(state) : props.class;
        return [
          "relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden",
          extra,
        ];
      }}
    >
      <Show
        when={rootId()}
        fallback={
          <>
            {props.empty ?? (
              <div class="text-muted-foreground flex h-full items-center justify-center p-4 text-sm">
                No open panels
              </div>
            )}
            <DockDropOverlay value={emptyDockTarget} class={dropOverlayClass} />
          </>
        }
      >
        {(id) => (
          <DockNodeView
            controller={controller}
            layout={layout}
            nodeId={id()}
            renderPanel={props.renderPanel}
          />
        )}
      </Show>
    </DockRoot>
  );
}
