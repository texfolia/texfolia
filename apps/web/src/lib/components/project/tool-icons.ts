import {
  Bot,
  Files,
  GitBranch,
  ListTree,
  MessageSquareText,
  MessagesSquare,
  Omega,
  Search,
  Settings,
} from "@lucide/svelte";

import type { ToolPanelId } from "#lib/projects/dock-layout.ts";

export const toolIcons: Record<ToolPanelId, typeof Files> = {
  chats: MessagesSquare,
  agent: Bot,
  search: Search,
  outline: ListTree,
  symbols: Omega,
  git: GitBranch,
  review: MessageSquareText,
  project: Files,
  settings: Settings,
};
