import { Columns2, FileText, Plus, Rows2, X } from "@lucide/solid";
import { type JSX, Portal } from "@solidjs/web";
import type { ChangeDetails, StateOf, TypesOf } from "@ui-sdk/core";
import { Button as UiButton } from "@ui-sdk/solid/button";
import {
  createParts,
  type PartProps,
  usePart,
  usePrimitive,
} from "@ui-sdk/solid/primitive";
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
  type ParentProps,
  Show,
  untrack,
  useContext,
} from "solid-js";

import {
  dock,
  type DockChangeReason,
  type DockEmptyNode,
  type DockGroupNode,
  type DockLayout,
  type DockNode,
  type DockPanel,
  type DockSplitNode,
  emptyDockTarget,
  normalizeDockLayout,
} from "~/primitives/dock";

import { Menu, MenuContent, MenuItem, MenuTrigger } from "./dropdown-menu";

import styles from "./dock.module.css";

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
  renderNewMenu?: (groupId: string | undefined) => JSX.Element;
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
  renderNewMenu?: (groupId: string | undefined) => JSX.Element;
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

export const DockPanelToolsHost = createContext<
  (() => HTMLElement | undefined) | null
>(null);

export function DockPanelTools(props: ParentProps) {
  const host = useContext(DockPanelToolsHost);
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
  const close = (id: string, event?: Event) => props.api.closePanel(id, event);

  return (
    <DockGroup value={props.group().id} class={styles.group}>
      <Tabs
        class={styles.tabs}
        value={activeTab()}
        onValueChange={(next) => {
          if (next) props.api.selectGroupTab(props.group().id, next);
        }}
      >
        <div class={styles.tabBar}>
          <div class={styles.tabStrip}>
            <TabsList aria-label="Open tabs" class={styles.tabList}>
              <For each={tabIds()}>
                {(panelId) => {
                  const panel = () => props.layout().panels[panelId];
                  const title = () => panel()?.title ?? panelId;
                  const name = () => title().split("/").pop() || title();
                  return (
                    <DockTabDrag value={panelId} class={styles.tab}>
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
                              class={styles.tabIcon}
                              strokeWidth={1.75}
                            />
                          }
                        >
                          {props.renderTabIcon!(panel()!)}
                        </Show>
                        <span
                          class={styles.tabTitle}
                          data-preview={panel()?.preview ? "" : undefined}
                        >
                          {name()}
                        </span>
                      </TabsTab>
                      <UiButton
                        tabindex={-1}
                        aria-label={`Close ${title()}`}
                        class={styles.tabClose}
                        onClick={(event) => close(panelId, event)}
                      >
                        <X aria-hidden="true" />
                      </UiButton>
                    </DockTabDrag>
                  );
                }}
              </For>
            </TabsList>
          </div>
          <div
            ref={(element) => {
              tools = element;
            }}
            class={styles.panelTools}
          />
          <DockGroupActions
            groupId={props.group().id}
            activePanel={activePanel()}
            api={props.api}
            stacked={props.stacked}
            renderNewMenu={props.renderNewMenu}
          />
        </div>
        <div class={styles.panelStack}>
          <For each={tabIds()}>
            {(panelId) => {
              const initialPanel = untrack(
                () => props.layout().panels[panelId],
              );
              return (
                <TabsPanel value={panelId} keepMounted class={styles.panel}>
                  <DockPanelToolsHost
                    value={() => (activeTab() === panelId ? tools : undefined)}
                  >
                    {initialPanel ? props.renderPanel(initialPanel) : null}
                  </DockPanelToolsHost>
                </TabsPanel>
              );
            }}
          </For>
        </div>
      </Tabs>
      <DockDropOverlay value={props.group().id} class={styles.dropOverlay} />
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
      class={styles.split}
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
                class={styles.splitHandle}
              />
            </Show>
            <ResizablePanel id={childId} minSize={15} class={styles.splitPanel}>
              <DockNodeView
                layout={props.layout}
                api={props.api}
                stacked={props.stacked}
                empty={props.empty}
                nodeId={childId}
                renderPanel={props.renderPanel}
                renderTabIcon={props.renderTabIcon}
                renderNewMenu={props.renderNewMenu}
              />
            </ResizablePanel>
          </>
        )}
      </For>
    </Resizable>
  );
}

function DockGroupActions(
  props: Pick<ViewProps, "api" | "stacked" | "renderNewMenu"> & {
    groupId?: string;
    activePanel?: DockPanel;
    emptyPane?: boolean;
  },
) {
  return (
    <div class={styles.tabActions}>
      <Show when={props.renderNewMenu}>
        <Menu>
          <MenuTrigger
            aria-label="New tab or file"
            title="New"
            class={styles.tabTool}
          >
            <Plus size={15} aria-hidden="true" />
          </MenuTrigger>
          <MenuContent align="end">
            {props.renderNewMenu?.(props.groupId)}
          </MenuContent>
        </Menu>
      </Show>
      <Show when={props.activePanel}>
        {(panel) => (
          <Menu
            onAction={(value) => {
              if (value === "right" || value === "bottom")
                props.api.splitPanel(panel().id, value);
            }}
          >
            <MenuTrigger
              aria-label="Split pane"
              title="Split pane"
              class={styles.tabTool}
            >
              <Columns2 size={15} aria-hidden="true" />
            </MenuTrigger>
            <MenuContent align="end">
              <MenuItem value="right" disabled={props.stacked}>
                <Columns2 size={15} aria-hidden="true" />
                Split right
              </MenuItem>
              <MenuItem value="bottom">
                <Rows2 size={15} aria-hidden="true" />
                Split down
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      </Show>
      <Show when={props.emptyPane && props.groupId}>
        {(id) => (
          <UiButton
            aria-label="Close empty pane"
            title="Close empty pane"
            class={styles.tabTool}
            onClick={() => props.api.closeEmptyPane(id())}
          >
            <X size={15} aria-hidden="true" />
          </UiButton>
        )}
      </Show>
    </div>
  );
}

function DockEmptyView(
  props: Pick<ViewProps, "api" | "empty" | "renderNewMenu"> & {
    node: () => DockEmptyNode;
  },
) {
  return (
    <DockGroup value={props.node().id} class={styles.group}>
      <div class={[styles.tabBar, styles.emptyTabBar]}>
        <DockGroupActions
          groupId={props.node().id}
          api={props.api}
          renderNewMenu={props.renderNewMenu}
          emptyPane
        />
      </div>
      <div class={styles.panelStack}>
        {props.empty ?? <div class={styles.empty}>No open panels</div>}
      </div>
      <DockDropOverlay value={props.node().id} class={styles.dropOverlay} />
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
                  renderNewMenu={props.renderNewMenu}
                />
              }
            >
              <DockEmptyView
                node={() => current() as DockEmptyNode}
                empty={props.empty}
                api={props.api}
                renderNewMenu={props.renderNewMenu}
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
            renderNewMenu={props.renderNewMenu}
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
    "renderNewMenu",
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
        return [styles.root, extra];
      },
      get children() {
        return (
          <Show
            when={rootId()}
            fallback={
              <>
                <Show when={props.renderNewMenu}>
                  <div class={[styles.tabBar, styles.emptyTabBar]}>
                    <DockGroupActions
                      api={handle.api}
                      renderNewMenu={props.renderNewMenu}
                    />
                  </div>
                </Show>
                <div class={styles.panelStack}>
                  {props.empty ?? (
                    <div class={styles.empty}>No open panels</div>
                  )}
                </div>
                <DockDropOverlay
                  value={emptyDockTarget}
                  class={styles.dropOverlay}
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
                renderNewMenu={props.renderNewMenu}
              />
            )}
          </Show>
        );
      },
    },
    "div",
  );
}
