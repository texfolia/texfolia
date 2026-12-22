export const AGENT_MODEL = "@cf/openai/gpt-oss-20b";
export const AGENT_MODEL_LABEL = "GPT OSS 20B";

export type AgentFilePolicy = "deny" | "ask" | "allow";

export type AgentPermissionMode = "read-only" | "custom" | "full";

export interface AgentChatSettings {
  title?: string;
  mode: "edit" | "research" | "review";
  visibility: "private" | "shared";
  permissionMode?: AgentPermissionMode;
  allowBuild?: boolean;
  allowReview?: boolean;
  allowGit?: boolean;
}
