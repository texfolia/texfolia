import {
  BubbleChatIcon,
  Comment01Icon,
  Files01Icon,
  GitBranchIcon,
  ListTreeIcon,
  OmegaIcon,
  Search01Icon,
  SparklesIcon,
} from "@hugeicons/core-free-icons";

import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "#components/ui/dropdown-menu.tsx";
import { type IconSvgElement } from "#components/ui/icon.tsx";
import type { Side, SidebarTool } from "#lib/projects/sidebar-layout.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

export const toolIcons: Record<SidebarTool, IconSvgElement> = {
  chats: BubbleChatIcon,
  agent: SparklesIcon,
  search: Search01Icon,
  outline: ListTreeIcon,
  symbols: OmegaIcon,
  git: GitBranchIcon,
  review: Comment01Icon,
  project: Files01Icon,
};

/** Moves a panel's icon along its sidebar, or to the other one. */
export function ToolMenuContent({ id, side }: { id: SidebarTool; side: Side }) {
  const workspace = useWorkspace();
  const panels = useWorkspaceState((state) => state.sidebars[side].panels);
  const index = panels.indexOf(id);
  const other = side === "left" ? "right" : "left";
  return (
    <DropdownMenuContent align="end" className="w-auto">
      <DropdownMenuItem
        value="side"
        onSelect={() => workspace.moveTool(id, other)}
      >
        Move to {other} sidebar
      </DropdownMenuItem>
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
    </DropdownMenuContent>
  );
}
