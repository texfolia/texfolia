import {
  Bot,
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
} from "lucide-react";

import type { ToolPanelId } from "#lib/projects/dock-layout.ts";

export const toolIcons: Record<ToolPanelId, LucideIcon> = {
  chats: MessagesSquare,
  agent: Bot,
  search: Search,
  outline: ListTree,
  symbols: Omega,
  git: GitBranch,
  review: MessageSquareText,
  project: Files,
  settings: Settings,
  problems: PanelBottom,
};
