import {
  MessagesSquare,
  Bot,
  Search,
  ListTree,
  GitBranch,
  MessageSquareText,
  Files,
  Settings,
  type FileText,
} from "@lucide/solid";

import type { ToolPanelId } from "~/lib/projects/dock-layout";

export const toolIcons: Record<ToolPanelId, typeof FileText> = {
  chats: MessagesSquare,
  agent: Bot,
  search: Search,
  outline: ListTree,
  git: GitBranch,
  review: MessageSquareText,
  project: Files,
  settings: Settings,
};
