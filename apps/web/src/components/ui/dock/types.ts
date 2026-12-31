import type { ChangeDetails } from "@ui-sdk/core";

export type DockOrientation = "horizontal" | "vertical";
export type DockDropZone = "center" | "left" | "right" | "top" | "bottom";
export type DockSplitDirection = "left" | "right" | "top" | "bottom";

export type DockPanel = {
  id: string;
  component: string;
  title: string;
  preview?: boolean;
  params?: Record<string, unknown>;
};

export type DockGroupNode = {
  type: "group";
  id: string;
  tabs: string[];
  activeTab: string | null;
};

export type DockSplitNode = {
  type: "split";
  id: string;
  orientation: DockOrientation;
  children: DockNode[];
  sizes: number[];
};

export type DockEmptyNode = {
  type: "empty";
  id: string;
};

export type DockNode = DockGroupNode | DockSplitNode | DockEmptyNode;

export type DockLayout = {
  version: 1;
  root: DockNode | null;
  panels: Record<string, DockPanel>;
  activeGroupId: string | null;
  activePanelId: string | null;
};

export type DockChangeReason =
  | "open"
  | "close"
  | "activate"
  | "move"
  | "split"
  | "resize"
  | "rename"
  | "restore"
  | "imperative";

export type DockDropTarget = {
  groupId: string;
  zone: DockDropZone;
};

export type OpenDockPanelOptions = {
  groupId?: string;
  position?: DockDropZone;
  index?: number;
  activate?: boolean;
  size?: number;
};

export type DockOptions = {
  /**
   * Where a dragged panel can go outside the dock. A panel that has such places
   * does not go in the dock.
   */
  externalTargets?: (
    panel: DockPanel,
    source: HTMLElement,
  ) =>
    | {
        move: (x: number, y: number) => void;
        end: (commit: boolean) => void;
      }
    | undefined;
  layout?: DockLayout;
  defaultLayout?: DockLayout;
  onLayoutChange?: (
    layout: DockLayout,
    details: ChangeDetails<DockChangeReason>,
  ) => void;
};
