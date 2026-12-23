export type AgentFilePolicy = "deny" | "ask" | "allow";

export type AgentPermissionMode = "read-only" | "custom" | "full";

export interface AgentChatSettings {
  title?: string;
  model?: string;
  mode: "edit" | "research" | "review";
  visibility: "private" | "shared";
  permissionMode?: AgentPermissionMode;
  allowBuild?: boolean;
  allowReview?: boolean;
  allowGit?: boolean;
}
