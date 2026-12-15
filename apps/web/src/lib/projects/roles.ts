// Project permissions, Google Docs style. Client-safe: the workspace and the
// sharing dialogs use the same names and labels as the access checks.

export const liveAccessMs = 60_000;

export const projectRoles = ["viewer", "editor"] as const;
export type ProjectRole = (typeof projectRoles)[number];

export const projectRoleLabels: Record<ProjectRole, string> = {
  viewer: "Can view",
  editor: "Can edit",
};

/**
 * What a request needs. Reading covers sources, the PDF, and existing
 * comments; writing edits sources, comments, and runs compiles and Git.
 */
export type ProjectAccessLevel = "read" | "write";

const levelRoles: Record<ProjectAccessLevel, ProjectRole> = {
  read: "viewer",
  write: "editor",
};

function rank(role: ProjectRole) {
  return projectRoles.indexOf(role);
}

export function roleAllows(role: ProjectRole, level: ProjectAccessLevel) {
  return rank(role) >= rank(levelRoles[level]);
}

/** The role with more access; grants from different sources add up. */
export function strongerRole<Role extends ProjectRole | null | undefined>(
  a: Role,
  b: Role,
) {
  if (!a) return b;
  if (!b) return a;
  return rank(a) >= rank(b) ? a : b;
}

export type ProjectPermissions = {
  role: ProjectRole;
  canWrite: boolean;
  // An anonymous share-link guest: no account, so no scratchpad or assistant,
  // and never more than view access.
  guest: boolean;
};

export function projectPermissions(
  role: ProjectRole,
  guest = false,
): ProjectPermissions {
  return {
    role,
    canWrite: roleAllows(role, "write"),
    guest,
  };
}
