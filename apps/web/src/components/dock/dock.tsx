import { Columns2, FileText, Rows2, X } from "@lucide/solid";
import { Portal, type JSX } from "@solidjs/web";
import { createParts, type PartProps } from "@ui-sdk/solid/primitive";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/solid/resizable";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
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

import { Button } from "~/components/ui/button";

import {
  dock,
  type DockDropZone,
  emptyDockTarget,
  keepDockPanel,
  normalizeDockLayout,
  removeDockPanel,
  resizeDockSplit,
  setGroupActiveTab,
  splitDockPanel,
  type DockGroupNode,
  type DockLayout,
  type DockNode,
  type DockPanel,
  type DockSplitNode,
} from "./dock-primitive";

export {
  activateDockGroup,
  activateDockPanel,
  addDockPanel,
  createEmptyDockLayout,
  dock,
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
  type DockChangeReason,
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

export type DockProps = Omit<PartProps<"div">, "children"> & {
  /** The layout to show. The dock never changes it; it asks through `onLayoutChange`. */
  layout: DockLayout;
  onLayoutChange: (layout: DockLayout) => void;
  renderPanel: (panel: DockPanel) => JSX.Element;
  stacked?: boolean;
  empty?: JSX.Element;
};

type ViewProps = {
  layout: () => DockLayout;
  stacked?: boolean;
  update: (change: (layout: DockLayout) => DockLayout) => void;
  renderPanel: (panel: DockPanel) => JSX.Element;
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

const PanelToolsHost = createContext<() => HTMLElement | undefined>();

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
  const close = (id: string) =>
    props.update((layout) => removeDockPanel(layout, id));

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
            props.update((layout) =>
              setGroupActiveTab(layout, props.group().id, next),
            );
          }
        }}
      >
        <div class="border-border bg-muted @container/dock flex shrink-0 flex-wrap items-center border-b select-none">
          <div
            class={[
              "flex h-10 min-w-0 flex-1 items-stretch sm:h-9",
              canSplit() ? "basis-56" : "basis-32",
            ]}
          >
            <TabsList
              aria-label="Open tabs"
              class={[
                "flex min-w-0 [scrollbar-width:thin] items-stretch gap-0.5 overflow-x-auto border-b-0 pt-1 pl-1",
                { "flex-1 pr-1": canSplit() },
              ]}
            >
              <For each={tabIds()}>
                {(panelId) => {
                  const panel = () => props.layout().panels[panelId];
                  const title = () => panel()?.title ?? panelId;
                  return (
                    <DockTabDrag
                      value={panelId}
                      class={[
                        "has-aria-selected:bg-background inline-flex max-w-56 items-center rounded-tl-md select-none data-dragging:opacity-50",
                        { "shrink-0 rounded-tr-md pr-2": canSplit() },
                      ]}
                    >
                      <TabsTab
                        value={panelId}
                        title={title()}
                        onKeyDown={(event) => {
                          if (event.key === "Delete") {
                            event.preventDefault();
                            close(panelId);
                          }
                        }}
                        onAuxClick={(event) => {
                          if (event.button === 1) close(panelId);
                        }}
                        onDblClick={() =>
                          props.update((layout) =>
                            keepDockPanel(layout, panelId),
                          )
                        }
                        class="text-muted-foreground hover:text-foreground data-selected:text-foreground mb-0 flex h-full min-w-0 flex-1 items-center gap-2 truncate border-0 pr-1 pl-3 text-[13px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-inset"
                      >
                        <FileText
                          aria-hidden="true"
                          class="size-3.5 shrink-0"
                          strokeWidth={1.5}
                        />
                        <span
                          class={
                            panel()?.preview ? "truncate italic" : "truncate"
                          }
                        >
                          {title()}
                        </span>
                      </TabsTab>
                    </DockTabDrag>
                  );
                }}
              </For>
            </TabsList>
            <Show when={activePanel()}>
              {(panel) => (
                <div
                  class={[
                    "flex shrink-0 items-center pr-1",
                    { "bg-background mt-1 rounded-tr-md": !canSplit() },
                  ]}
                >
                  <Button
                    variant="ghost"
                    aria-label={`Close ${panel().title}`}
                    title={`Close ${panel().title}`}
                    class="text-muted-foreground hover:bg-accent hover:text-foreground size-6 rounded-sm bg-transparent p-0"
                    onClick={() => close(panel().id)}
                  >
                    <X class="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                </div>
              )}
            </Show>
            <Show when={canSplit() && activePanel()}>
              {(panel) => (
                <div class="border-border flex shrink-0 items-center gap-0.5 border-l px-1">
                  <Show when={!props.stacked}>
                    <Button
                      variant="ghost"
                      aria-label={`Split ${panel().title} right`}
                      title="Split right"
                      class="text-muted-foreground hover:bg-accent hover:text-foreground size-7 rounded-sm bg-transparent p-0"
                      onClick={() =>
                        props.update((layout) =>
                          splitDockPanel(layout, panel().id, "right"),
                        )
                      }
                    >
                      <Columns2
                        size={13}
                        strokeWidth={1.5}
                        aria-hidden="true"
                      />
                    </Button>
                  </Show>
                  <Button
                    variant="ghost"
                    aria-label={`Split ${panel().title} down`}
                    title="Split down"
                    class="text-muted-foreground hover:bg-accent hover:text-foreground size-7 rounded-sm bg-transparent p-0"
                    onClick={() =>
                      props.update((layout) =>
                        splitDockPanel(layout, panel().id, "bottom"),
                      )
                    }
                  >
                    <Rows2 size={13} strokeWidth={1.5} aria-hidden="true" />
                  </Button>
                </div>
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
      orientation={orientation()}
      layout={props.split().sizes}
      onLayoutChange={(sizes) =>
        props.update((layout) =>
          resizeDockSplit(layout, props.split().id, sizes),
        )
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
                layout={props.layout}
                stacked={props.stacked}
                update={props.update}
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
            <DockGroupView
              layout={props.layout}
              stacked={props.stacked}
              update={props.update}
              group={() => current() as DockGroupNode}
              renderPanel={props.renderPanel}
            />
          }
        >
          <DockSplitView
            layout={props.layout}
            stacked={props.stacked}
            update={props.update}
            split={() => current() as DockSplitNode}
            renderPanel={props.renderPanel}
          />
        </Show>
      )}
    </Show>
  );
}

export function Dock(props: DockProps) {
  const layout = createMemo(() => normalizeDockLayout(props.layout));
  const update = (change: (layout: DockLayout) => DockLayout) => {
    const next = change(layout());
    if (next !== layout()) props.onLayoutChange(next);
  };

  const rest = omit(
    props,
    "layout",
    "onLayoutChange",
    "renderPanel",
    "stacked",
    "empty",
    "class",
  );

  const rootId = createMemo(() => layout().root?.id);

  return (
    <DockRoot
      {...rest}
      layout={layout()}
      onLayoutChange={(next, details) => {
        if (!details.canceled) props.onLayoutChange(next);
      }}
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
            layout={layout}
            stacked={props.stacked}
            update={update}
            nodeId={id()}
            renderPanel={props.renderPanel}
          />
        )}
      </Show>
    </DockRoot>
  );
}
