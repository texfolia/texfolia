import { Columns2, FileText, Rows2, X } from "@lucide/solid";
import { Portal, type JSX } from "@solidjs/web";
import type { ChangeDetails, StateOf, TypesOf } from "@ui-sdk/core";
import { Button as UiButton } from "@ui-sdk/solid/button";
import {
  createParts,
  usePart,
  usePrimitive,
  type PartProps,
} from "@ui-sdk/solid/primitive";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/solid/resizable";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import { Toolbar, ToolbarButton } from "@ui-sdk/solid/toolbar";
import {
  createContext,
  createMemo,
  For,
  omit,
  Show,
  untrack,
  useContext,
  type ParentProps,
} from "solid-js";

import {
  dock,
  type DockChangeReason,
  type DockDropZone,
  type DockEmptyNode,
  emptyDockTarget,
  normalizeDockLayout,
  type DockGroupNode,
  type DockLayout,
  type DockNode,
  type DockPanel,
  type DockSplitNode,
} from "./dock-primitive";

import workspace from "~/styles/workspace.module.css";

export {
  activateDockGroup,
  activateDockPanel,
  addDockPanel,
  createEmptyDockLayout,
  dock,
  findDockEmpty,
  findDockGroup,
  findDockGroupByPanel,
  listDockGroups,
  keepDockPanel,
  previewDockPanel,
  moveDockPanel,
  normalizeDockLayout,
  removeDockPanel,
  resizeDockSplit,
  setDockPanelTitle,
  setGroupActiveTab,
  splitDockPanel,
  startDockPanelDrag,
  toggleDockPanel,
  type DockChangeReason,
  type DockDropTarget,
  type DockDropZone,
  type DockEmptyNode,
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
  Group: DockGroup,
  TabDrag: DockTabDrag,
  DropOverlay: DockDropOverlay,
} = createParts(dock, {
  group: "div",
  "tab-drag": "div",
  "drop-overlay": "div",
});

type DockApi = TypesOf<typeof dock>["api"];

export type DockProps = Omit<
  PartProps<"div", StateOf<typeof dock, "root">>,
  "children"
> & {
  layout: DockLayout;
  onLayoutChange: (
    layout: DockLayout,
    details?: ChangeDetails<DockChangeReason>,
  ) => void;
  onActivePanelChange?: (panelId: string | null) => void;
  renderPanel: (panel: DockPanel) => JSX.Element;
  renderTabIcon?: (panel: DockPanel) => JSX.Element;
  stacked?: boolean;
  empty?: JSX.Element;
};

type ViewProps = {
  layout: () => DockLayout;
  api: DockApi;
  stacked?: boolean;
  empty?: JSX.Element;
  renderPanel: (panel: DockPanel) => JSX.Element;
  renderTabIcon?: (panel: DockPanel) => JSX.Element;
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

const PanelToolsHost = createContext<(() => HTMLElement | undefined) | null>(
  null,
);

export function DockPanelTools(props: ParentProps) {
  const host = useContext(PanelToolsHost);
  if (!host) return props.children;
  return (
    <Show when={host()}>
      {(target) => <Portal mount={target()}>{props.children}</Portal>}
    </Show>
  );
}

function DockGroupView(props: ViewProps & { group: () => DockGroupNode }) {
  let tools: HTMLDivElement | undefined;
  const tabIds = createMemo(() => props.group().tabs);
  const activeTab = () => props.group().activeTab;
  const activePanel = () => {
    const id = activeTab();
    return id ? props.layout().panels[id] : undefined;
  };
  const canSplit = () => tabIds().length > 1;
  const close = (id: string, event?: Event) => props.api.closePanel(id, event);

  return (
    <DockGroup
      value={props.group().id}
      class="bg-background relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      <Tabs
        class="flex h-full min-h-0 min-w-0 flex-1 flex-col"
        value={activeTab()}
        onValueChange={(next) => {
          if (next) props.api.selectGroupTab(props.group().id, next);
        }}
      >
        <div class={[workspace.tabBar, "@container/dock"]}>
          <div
            class={[
              "flex h-9 min-w-0 flex-1 items-stretch sm:h-8",
              canSplit() ? "basis-56" : "basis-32",
            ]}
          >
            <TabsList
              aria-label="Open tabs"
              class="flex min-w-0 flex-1 [scrollbar-width:none] items-stretch gap-0 overflow-x-auto overflow-y-hidden border-0 p-0"
            >
              <For each={tabIds()}>
                {(panelId) => {
                  const panel = () => props.layout().panels[panelId];
                  const title = () => panel()?.title ?? panelId;
                  const name = () => title().split("/").pop() || title();
                  return (
                    <DockTabDrag value={panelId} class={workspace.tab}>
                      <TabsTab
                        value={panelId}
                        title={title()}
                        onKeyDown={(event) => {
                          if (event.key === "Delete") {
                            event.preventDefault();
                            close(panelId, event);
                          }
                        }}
                        onAuxClick={(event) => {
                          if (event.button === 1) close(panelId, event);
                        }}
                        onDblClick={(event) =>
                          props.api.keepPanel(panelId, event)
                        }
                      >
                        <Show
                          when={panel() && props.renderTabIcon}
                          fallback={
                            <FileText
                              aria-hidden="true"
                              class="size-3.5 shrink-0 opacity-70"
                              strokeWidth={1.75}
                            />
                          }
                        >
                          {props.renderTabIcon!(panel()!)}
                        </Show>
                        <span
                          class={
                            panel()?.preview ? "truncate italic" : "truncate"
                          }
                        >
                          {name()}
                        </span>
                      </TabsTab>
                      <UiButton
                        tabindex={-1}
                        aria-label={`Close ${title()}`}
                        class={workspace.tabClose}
                        onClick={(event) => close(panelId, event)}
                      >
                        <X aria-hidden="true" />
                      </UiButton>
                    </DockTabDrag>
                  );
                }}
              </For>
            </TabsList>
            <Show when={canSplit() && activePanel()}>
              {(panel) => (
                <Toolbar
                  aria-label="Split group"
                  class="flex shrink-0 items-center gap-px border-0 bg-transparent px-1 py-0"
                >
                  <Show when={!props.stacked}>
                    <ToolbarButton
                      aria-label={`Split ${panel().title} right`}
                      title="Split right"
                      class={workspace.tabTool}
                      onClick={(event) =>
                        props.api.splitPanel(panel().id, "right", event)
                      }
                    >
                      <Columns2
                        size={13}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </ToolbarButton>
                  </Show>
                  <ToolbarButton
                    aria-label={`Split ${panel().title} down`}
                    title="Split down"
                    class={workspace.tabTool}
                    onClick={(event) =>
                      props.api.splitPanel(panel().id, "bottom", event)
                    }
                  >
                    <Rows2 size={13} strokeWidth={1.75} aria-hidden="true" />
                  </ToolbarButton>
                </Toolbar>
              )}
            </Show>
          </div>
          <div
            ref={(element) => {
              tools = element;
            }}
            class="ms-auto max-w-full min-w-0 overflow-x-auto"
          />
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
                  <PanelToolsHost
                    value={() => (activeTab() === panelId ? tools : undefined)}
                  >
                    {initialPanel ? props.renderPanel(initialPanel) : null}
                  </PanelToolsHost>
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

function DockSplitView(props: ViewProps & { split: () => DockSplitNode }) {
  const childIds = createMemo(() =>
    props.split().children.map((child) => child.id),
  );
  const orientation = () =>
    props.stacked ? "vertical" : props.split().orientation;

  return (
    <Resizable
      aria-label="Editor splits"
      orientation={orientation()}
      layout={props.split().sizes}
      onLayoutChange={(sizes) => props.api.resizeSplit(props.split().id, sizes)}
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
                class={workspace.splitHandle}
              />
            </Show>
            <ResizablePanel
              id={childId}
              minSize={15}
              class="flex min-h-0 min-w-0 overflow-hidden p-0"
            >
              <DockNodeView
                layout={props.layout}
                api={props.api}
                stacked={props.stacked}
                empty={props.empty}
                nodeId={childId}
                renderPanel={props.renderPanel}
                renderTabIcon={props.renderTabIcon}
              />
            </ResizablePanel>
          </>
        )}
      </For>
    </Resizable>
  );
}

function DockEmptyView(props: {
  node: () => DockEmptyNode;
  empty?: JSX.Element;
}) {
  return (
    <DockGroup
      value={props.node().id}
      class="bg-background relative flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    >
      {props.empty ?? (
        <div class="text-muted-foreground flex h-full items-center justify-center p-4 text-sm">
          No open panels
        </div>
      )}
      <DockDropOverlay value={props.node().id} class={dropOverlayClass} />
    </DockGroup>
  );
}

function DockNodeView(props: ViewProps & { nodeId: string }) {
  const node = createMemo(() =>
    findNodeById(props.layout().root, props.nodeId),
  );

  return (
    <Show when={node()}>
      {(current) => (
        <Show
          when={current().type === "split"}
          fallback={
            <Show
              when={current().type === "empty"}
              fallback={
                <DockGroupView
                  layout={props.layout}
                  api={props.api}
                  stacked={props.stacked}
                  empty={props.empty}
                  group={() => current() as DockGroupNode}
                  renderPanel={props.renderPanel}
                  renderTabIcon={props.renderTabIcon}
                />
              }
            >
              <DockEmptyView
                node={() => current() as DockEmptyNode}
                empty={props.empty}
              />
            </Show>
          }
        >
          <DockSplitView
            layout={props.layout}
            api={props.api}
            stacked={props.stacked}
            empty={props.empty}
            split={() => current() as DockSplitNode}
            renderPanel={props.renderPanel}
            renderTabIcon={props.renderTabIcon}
          />
        </Show>
      )}
    </Show>
  );
}

export function Dock(props: DockProps) {
  const layout = createMemo(() => normalizeDockLayout(props.layout));
  const handle = usePrimitive(dock, () => ({
    layout: layout(),
    onLayoutChange: (next, details) => {
      if (!details.canceled) props.onLayoutChange(next, details);
    },
    onActivePanelChange: props.onActivePanelChange,
  }));

  const rest = omit(
    props,
    "layout",
    "onLayoutChange",
    "onActivePanelChange",
    "renderPanel",
    "renderTabIcon",
    "stacked",
    "empty",
    "class",
  );

  const rootId = createMemo(() => layout().root?.id);

  return usePart(
    handle,
    "root",
    undefined,
    {
      ...rest,
      class: (state: StateOf<typeof dock, "root">) => {
        const extra =
          typeof props.class === "function" ? props.class(state) : props.class;
        return [
          "relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden",
          extra,
        ];
      },
      get children() {
        return (
          <Show
            when={rootId()}
            fallback={
              <>
                {props.empty ?? (
                  <div class="text-muted-foreground flex h-full items-center justify-center p-4 text-sm">
                    No open panels
                  </div>
                )}
                <DockDropOverlay
                  value={emptyDockTarget}
                  class={dropOverlayClass}
                />
              </>
            }
          >
            {(id) => (
              <DockNodeView
                layout={layout}
                api={handle.api}
                stacked={props.stacked}
                empty={props.empty}
                nodeId={id()}
                renderPanel={props.renderPanel}
                renderTabIcon={props.renderTabIcon}
              />
            )}
          </Show>
        );
      },
    },
    "div",
  );
}
