import { Button } from "@ui-sdk/react/button";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { usePart, usePrimitive } from "@ui-sdk/react/primitive";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/react/resizable";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Columns2, Plus, Rows2, X } from "lucide-react";
import {
  type ComponentType,
  createContext,
  Fragment,
  type ReactNode,
  use,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { cn } from "../cn.ts";
import { dock, emptyDockTarget } from "./dock-primitive.ts";
import type {
  DockGroupNode,
  DockLayout,
  DockNode,
  DockOptions,
  DockPanel,
  DockSplitDirection,
} from "./types.ts";

import menuStyles from "../menu.module.css";
import styles from "./dock.module.css";

interface DockProps {
  externalTargets?: DockOptions["externalTargets"];
  layout: DockLayout;
  onLayoutChange: (layout: DockLayout) => void;
  /** Shows a panel. Memoize it, so that resizing the dock leaves it alone. */
  Panel: ComponentType<{ panel: DockPanel }>;
  TabIcon?: ComponentType<{ panel: DockPanel }>;
  /** The items of the menu that opens something new in a group. */
  NewMenu?: ComponentType<{ groupId?: string }>;
  empty?: ReactNode;
  className?: string;
  "aria-label"?: string;
}

type DockContext = Pick<
  DockProps,
  "layout" | "Panel" | "TabIcon" | "NewMenu"
> & {
  api: ReturnType<typeof usePrimitive<typeof dock>>["api"];
};

const DockContext = createContext<DockContext | null>(null);

function useDock() {
  const context = use(DockContext);
  if (!context) throw new Error("Dock parts go inside a Dock.");
  return context;
}

export function Dock({
  layout,
  onLayoutChange,
  externalTargets,
  Panel,
  TabIcon,
  NewMenu,
  empty = "No open panels",
  className,
  "aria-label": ariaLabel = "Workspace dock",
}: DockProps) {
  const handle = usePrimitive(dock, {
    layout,
    externalTargets,
    onLayoutChange: (next) => onLayoutChange(next),
  });
  return usePart(
    handle,
    "root",
    {},
    {
      "aria-label": ariaLabel,
      className: cn(styles.root, className),
      children: (
        <DockContext
          value={{ api: handle.api, layout, Panel, TabIcon, NewMenu }}
        >
          {layout.root ? (
            <DockNodeView node={layout.root} />
          ) : (
            <>
              {NewMenu && (
                <div className={cn(styles.tabBar, styles.emptyTabBar)}>
                  <DockGroupActions />
                </div>
              )}
              <div className={styles.panelStack}>
                <div className={styles.empty}>{empty}</div>
              </div>
              <DropOverlay target={emptyDockTarget} />
            </>
          )}
        </DockContext>
      ),
    },
    "div",
  );
}

function DropOverlay({ target }: { target: string }) {
  return usePart(
    dock,
    "drop-overlay",
    { value: target },
    { className: styles.dropOverlay },
    "div",
  );
}

function DockGroup({ id, children }: { id: string; children: ReactNode }) {
  return usePart(
    dock,
    "group",
    { value: id },
    { className: styles.group, children },
    "div",
  );
}

function DockNodeView({ node }: { node: DockNode }) {
  const { api } = useDock();
  if (node.type === "split")
    return (
      <Resizable
        orientation={node.orientation}
        layout={node.sizes}
        onLayoutChange={(sizes) => api.resizeSplit(node.id, sizes)}
        className={styles.split}
      >
        {node.children.map((child, index) => (
          <Fragment key={child.id}>
            {index > 0 && (
              <ResizableHandle
                aria-label={
                  node.orientation === "horizontal"
                    ? "Resize columns"
                    : "Resize rows"
                }
                className={styles.splitHandle}
              />
            )}
            <ResizablePanel minSize={15} className={styles.splitPanel}>
              <DockNodeView node={child} />
            </ResizablePanel>
          </Fragment>
        ))}
      </Resizable>
    );
  return (
    <DockGroup id={node.id}>
      {node.type === "group" ? (
        <DockGroupTabs node={node} />
      ) : (
        <>
          <div className={cn(styles.tabBar, styles.emptyTabBar)}>
            <DockGroupActions groupId={node.id} emptyPane />
          </div>
          <div className={styles.panelStack}>
            <div className={styles.empty}>Drop a tab here or open a file</div>
          </div>
        </>
      )}
      <DropOverlay target={node.id} />
    </DockGroup>
  );
}

function DockGroupTabs({ node }: { node: DockGroupNode }) {
  const { api, layout, Panel } = useDock();
  const [toolsHost, setToolsHost] = useState<HTMLElement | null>(null);
  const panels = node.tabs.flatMap((id) => layout.panels[id] ?? []);
  return (
    <Tabs
      value={node.activeTab ?? undefined}
      onValueChange={(value) => {
        if (value) api.selectGroupTab(node.id, value);
      }}
      className={styles.tabs}
    >
      <div className={styles.tabBar}>
        <div className={styles.tabStrip}>
          <TabsList aria-label="Open tabs" className={styles.tabList}>
            {panels.map((panel) => (
              <DockTab key={panel.id} panel={panel} />
            ))}
          </TabsList>
        </div>
        <div ref={setToolsHost} className={styles.panelTools} />
        <DockGroupActions
          groupId={node.id}
          activePanel={panels.find(({ id }) => id === node.activeTab)}
        />
      </div>
      <div className={styles.panelStack}>
        {panels.map((panel) => (
          <TabsPanel
            key={panel.id}
            value={panel.id}
            keepMounted
            className={styles.panel}
          >
            <PanelToolsHost
              value={panel.id === node.activeTab ? toolsHost : null}
            >
              <Panel panel={panel} />
            </PanelToolsHost>
          </TabsPanel>
        ))}
      </div>
    </Tabs>
  );
}

export const PanelToolsHost = createContext<HTMLElement | null | undefined>(
  undefined,
);

/**
 * Puts a panel's own controls in the tab bar while the panel is showing. They
 * stay in place outside a dock.
 */
export function DockPanelTools({ children }: { children: ReactNode }) {
  const host = use(PanelToolsHost);
  if (host === undefined) return children;
  return host && createPortal(children, host);
}

function DockTab({ panel }: { panel: DockPanel }) {
  const { api, TabIcon } = useDock();
  const { id, title } = panel;
  return usePart(
    dock,
    "tab-drag",
    { value: id },
    {
      className: styles.tab,
      children: (
        <>
          <TabsTab
            value={id}
            title={title}
            onDoubleClick={(event) => api.keepPanel(id, event.nativeEvent)}
            onAuxClick={(event) => {
              if (event.button !== 1) return;
              event.preventDefault();
              api.closePanel(id, event.nativeEvent);
            }}
            onKeyDown={(event) => {
              if (event.key !== "Delete") return;
              event.preventDefault();
              api.closePanel(id, event.nativeEvent);
            }}
          >
            {TabIcon && <TabIcon panel={panel} />}
            <span
              className={styles.tabTitle}
              data-preview={panel.preview ? "" : undefined}
            >
              {title.split("/").pop() || title}
            </span>
          </TabsTab>
          <Button
            tabIndex={-1}
            className={styles.tabClose}
            aria-label={`Close ${title}`}
            data-dock-no-drag=""
            onClick={(event) => {
              event.stopPropagation();
              api.closePanel(id, event.nativeEvent);
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </>
      ),
    },
    "div",
  );
}

function DockGroupActions({
  groupId,
  activePanel,
  emptyPane = false,
}: {
  groupId?: string;
  activePanel?: DockPanel;
  emptyPane?: boolean;
}) {
  const { api, NewMenu } = useDock();
  const split = (direction: DockSplitDirection) => {
    if (activePanel) api.splitPanel(activePanel.id, direction);
  };
  return (
    <div className={styles.tabActions}>
      {NewMenu && (
        <Menu>
          <MenuTrigger
            aria-label="New tab or file"
            title="New"
            className={styles.tabTool}
            data-dock-no-drag=""
          >
            <Plus size={15} aria-hidden="true" />
          </MenuTrigger>
          <MenuContent align="end" className={menuStyles.content}>
            <NewMenu groupId={groupId} />
          </MenuContent>
        </Menu>
      )}
      {activePanel && (
        <Menu>
          <MenuTrigger
            aria-label="Split pane"
            title="Split pane"
            className={styles.tabTool}
            data-dock-no-drag=""
          >
            <Columns2 size={14} aria-hidden="true" />
          </MenuTrigger>
          <MenuContent align="end" className={menuStyles.content}>
            <MenuItem value="right" onSelect={() => split("right")}>
              <MenuItemIcon>
                <Columns2 size={14} aria-hidden="true" />
              </MenuItemIcon>
              Split right
            </MenuItem>
            <MenuItem value="bottom" onSelect={() => split("bottom")}>
              <MenuItemIcon>
                <Rows2 size={14} aria-hidden="true" />
              </MenuItemIcon>
              Split down
            </MenuItem>
          </MenuContent>
        </Menu>
      )}
      {emptyPane && groupId && (
        <Button
          className={styles.tabTool}
          aria-label="Close empty pane"
          title="Close pane"
          data-dock-no-drag=""
          onClick={() => api.closeEmptyPane(groupId)}
        >
          <X size={14} aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}
