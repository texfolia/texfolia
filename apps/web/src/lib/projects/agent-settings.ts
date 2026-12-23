import * as v from "valibot";

/** What an agent can do to a project, grouped by what a mistake would cost. */
export const agentActions = {
  edit: "Edit text",
  files: "Create, move and delete files",
  review: "Comment and suggest",
  build: "Run builds",
  git: "Change the local Git copy",
  remote: "Pull and push",
} as const;

export type AgentAction = keyof typeof agentActions;

export const agentDecisions = {
  allow: "Allow",
  ask: "Ask first",
  deny: "Never",
} as const;

const decision = v.picklist(
  Object.keys(agentDecisions) as (keyof typeof agentDecisions)[],
);
export type AgentDecision = v.InferOutput<typeof decision>;

export const agentPermissionsSchema = v.object(
  v.entriesFromList(Object.keys(agentActions) as AgentAction[], decision),
);
export type AgentPermissions = v.InferOutput<typeof agentPermissionsSchema>;

/** Asks before anything that changes the manuscript or leaves Texfolia. */
export const riskBasedPermissions: AgentPermissions = {
  edit: "ask",
  files: "ask",
  review: "allow",
  build: "allow",
  git: "ask",
  remote: "ask",
};

function everyAction(decision: AgentDecision) {
  return {
    edit: decision,
    files: decision,
    review: decision,
    build: decision,
    git: decision,
    remote: decision,
  };
}

export const readOnlyPermissions: AgentPermissions = everyAction("deny");

export const agentAccessModes = {
  "read-only": "Read only",
  risk: "Ask for risky changes",
  full: "Full access",
  custom: "Custom",
} as const;

export const agentAccessSchema = v.picklist(
  Object.keys(agentAccessModes) as (keyof typeof agentAccessModes)[],
);
export type AgentAccess = v.InferOutput<typeof agentAccessSchema>;

export function agentPermissions(settings: {
  access: AgentAccess;
  permissions: AgentPermissions;
}): AgentPermissions {
  switch (settings.access) {
    case "read-only":
      return readOnlyPermissions;
    case "full":
      return everyAction("allow");
    case "risk":
      return riskBasedPermissions;
    case "custom":
      return settings.permissions;
  }
}

export const agentModes = ["edit", "research", "review"] as const;
export type AgentMode = (typeof agentModes)[number];

/** The settings that a chat message is sent with. */
export const agentRequestSchema = v.object({
  title: v.optional(
    v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(100)),
  ),
  model: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(255))),
  mode: v.optional(v.picklist(agentModes), "edit"),
  visibility: v.optional(v.picklist(["private", "shared"]), "private"),
  permissions: agentPermissionsSchema,
  activePath: v.optional(v.pipe(v.string(), v.maxLength(1024))),
});
export type AgentRequest = v.InferInput<typeof agentRequestSchema>;

/** What a run was allowed to do. An approved run continues on the same terms. */
export type AgentRunRequest = {
  prompt: string;
  mode: AgentMode;
  permissions: AgentPermissions;
};
