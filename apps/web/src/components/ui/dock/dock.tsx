import {
  Cancel01Icon,
  LayoutTwoColumnIcon,
  PanelBottomIcon,
  PanelLeftIcon,
  PanelRightIcon,
  PanelTopIcon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons";
import { Button } from "@ui-sdk/react/button";
import { usePart, usePrimitive } from "@ui-sdk/react/primitive";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/react/resizable";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { cn } from "cn";
import {
  type ComponentType,
  createContext,
  Fragment,
  type ReactNode,
  use,
} from "react";

import { Icon } from "#components/ui/icon.tsx";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../dropdown-menu.tsx";
import { dock, emptyDockTarget } from "./dock-primitive.ts";
import type {
  DockGroupNode,
  DockLayout,
  DockNode,
  DockOptions,
  DockPanel,
  DockSplitDirection,
} from "./types.ts";

import styles from "./dock.module.css";

interface DockProps {
  externalTargets?: DockOptions["externalTargets"];
  layout: DockLayout;
  onLayoutChange: (layout: DockLayout) => void;
  /** Shows a panel. Memoize it, so that resizing the dock leaves it alone. */
  Panel: ComponentType<{ panel: DockPanel }>;
  TabIcon?: ComponentType<{ panel: DockPanel }>;
  /** The items of the menu that opens something new in a group. */
  newMenu?: (groupId?: string) => ReactNode;
  /** The keys that split a pane, to show in its menu. */
  splitShortcuts?: Partial<Record<DockSplitDirection, string>>;
  empty?: ReactNode;
  className?: string;
  "aria-label"?: string;
}

type DockContext = Pick<
  DockProps,
  "layout" | "Panel" | "TabIcon" | "newMenu" | "splitShortcuts"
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
  newMenu,
  splitShortcuts,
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
          value={{
            api: handle.api,
            layout,
            Panel,
            TabIcon,
            newMenu,
            splitShortcuts,
          }}
        >
          {layout.root ? (
            <DockNodeView node={layout.root} />
          ) : (
            <>
              {newMenu && (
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
            <Panel panel={panel} />
          </TabsPanel>
        ))}
      </div>
    </Tabs>
  );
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
          <span className={styles.tabClose}>
            <Button
              tabIndex={-1}
              aria-label={`Close ${title}`}
              data-dock-no-drag=""
              onClick={(event) => {
                event.stopPropagation();
                api.closePanel(id, event.nativeEvent);
              }}
            >
              <Icon icon={Cancel01Icon} />
            </Button>
          </span>
        </>
      ),
    },
    "div",
  );
}

const splits = [
  { direction: "right", label: "Split right", icon: PanelRightIcon },
  { direction: "left", label: "Split left", icon: PanelLeftIcon },
  { direction: "top", label: "Split up", icon: PanelTopIcon },
  { direction: "bottom", label: "Split down", icon: PanelBottomIcon },
] as const;

function DockGroupActions({
  groupId,
  activePanel,
  emptyPane = false,
}: {
  groupId?: string;
  activePanel?: DockPanel;
  emptyPane?: boolean;
}) {
  const { api, newMenu, splitShortcuts } = useDock();
  return (
    <div className={styles.tabActions}>
      {newMenu && (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="New"
            title="New"
            className={styles.tabTool}
            data-dock-no-drag=""
          >
            <Icon icon={PlusSignIcon} size={15} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto">
            {newMenu(groupId)}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {activePanel && (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Split pane"
            title="Split pane"
            className={styles.tabTool}
            data-dock-no-drag=""
          >
            <Icon icon={LayoutTwoColumnIcon} size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto">
            {splits.map(({ direction, label, icon }) => (
              <DropdownMenuItem
                key={direction}
                value={direction}
                onSelect={() => api.splitPanel(activePanel.id, direction)}
              >
                <Icon icon={icon} />
                {label}
                {splitShortcuts?.[direction] && (
                  <DropdownMenuShortcut>
                    {splitShortcuts[direction]}
                  </DropdownMenuShortcut>
                )}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {emptyPane && groupId && (
        <Button
          className={styles.tabTool}
          aria-label="Close empty pane"
          title="Close pane"
          data-dock-no-drag=""
          onClick={() => api.closeEmptyPane(groupId)}
        >
          <Icon icon={Cancel01Icon} size={14} />
        </Button>
      )}
    </div>
  );
}
