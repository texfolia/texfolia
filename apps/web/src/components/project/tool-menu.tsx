import {
  ChevronDown,
  Files,
  GitBranch,
  ListTree,
  type LucideIcon,
  MessageSquareText,
  MessagesSquare,
  Omega,
  PanelBottom,
  Search,
  Settings,
  Sparkles,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu.tsx";
import { type ToolPanelId, toolPanels } from "#lib/projects/dock-layout.ts";
import type { Side, SidebarTool } from "#lib/projects/sidebar-layout.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import dockStyles from "#components/ui/dock/dock.module.css";

export const toolIcons: Record<ToolPanelId, LucideIcon> = {
  chats: MessagesSquare,
  agent: Sparkles,
  search: Search,
  outline: ListTree,
  symbols: Omega,
  git: GitBranch,
  review: MessageSquareText,
  project: Files,
  settings: Settings,
  problems: PanelBottom,
};

type ToolMenuProps = { id: SidebarTool; side?: Side | "bottom" };

export function ToolMenu(props: ToolMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Move ${toolPanels[props.id].title}`}
        className={dockStyles.tabTool}
      >
        <ChevronDown size={14} aria-hidden="true" />
      </DropdownMenuTrigger>
      <ToolMenuContent {...props} />
    </DropdownMenu>
  );
}

/** Where a panel can move, for its own menu and its icon's context menu. */
export function ToolMenuContent({ id, side }: ToolMenuProps) {
  const workspace = useWorkspace();
  const panels = useWorkspaceState((state) =>
    side && side !== "bottom" ? state.sidebars[side].panels : undefined,
  );
  const index = panels?.indexOf(id) ?? -1;
  return (
    <DropdownMenuContent align="end" className="w-auto">
      {side !== "left" && (
        <DropdownMenuItem
          value="left"
          onSelect={() => workspace.moveTool(id, "left")}
        >
          Move to left sidebar
        </DropdownMenuItem>
      )}
      {side && (
        <DropdownMenuItem
          value="center"
          onSelect={() => workspace.moveTool(id, "center")}
        >
          Move to center
        </DropdownMenuItem>
      )}
      {side !== "right" && (
        <DropdownMenuItem
          value="right"
          onSelect={() => workspace.moveTool(id, "right")}
        >
          Move to right sidebar
        </DropdownMenuItem>
      )}
      {id === "problems" && side !== "bottom" && (
        <DropdownMenuItem
          value="bottom"
          onSelect={() => workspace.returnToBottom()}
        >
          Move to bottom
        </DropdownMenuItem>
      )}
      {side && side !== "bottom" && panels && panels.length > 1 && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            value="earlier"
            disabled={index === 0}
            onSelect={() => workspace.moveTool(id, side, index - 1)}
          >
            Move earlier in footer
          </DropdownMenuItem>
          <DropdownMenuItem
            value="later"
            disabled={index === panels.length - 1}
            onSelect={() => workspace.moveTool(id, side, index + 1)}
          >
            Move later in footer
          </DropdownMenuItem>
        </>
      )}
    </DropdownMenuContent>
  );
}
