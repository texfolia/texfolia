import type * as v from "valibot";

import type {
  createNodeSchema,
  renameNodeSchema,
} from "#/lib/projects/project.schema";

import type { createProjectNode as createNode } from "../../src/lib/projects/nodes.server";

async function postFixture(path: string, data: unknown) {
  const response = await fetch(path, {
    method: "POST",
    body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error(await response.text());
  return response;
}

export async function createProjectNode({
  data,
}: {
  data: v.InferInput<typeof createNodeSchema>;
}): Promise<Awaited<ReturnType<typeof createNode>>> {
  return (await postFixture("/fixture/nodes", data)).json();
}

export async function deleteProjectNode() {
  await new Promise((resolve) => setTimeout(resolve, 100));
  throw new Error("Delete unavailable");
}

export async function renameProjectNode({
  data,
}: {
  data: v.InferInput<typeof renameNodeSchema>;
}) {
  await postFixture("/fixture/rename", data);
}

export async function gitAction() {
  return {
    status: {
      remote: null,
      branch: null,
      branches: [],
      commits: [],
      changes: [],
    },
  };
}
export async function getGitBranch() {
  return null;
}
export async function getGitAccounts() {
  return { github: false, gitlab: false };
}
export async function getProjectAccess() {
  return { canManage: false, organization: null, owner: null, people: [] };
}

export async function updateProjectFormatting({
  data,
}: {
  data: {
    projectId: string;
    formatting: { indent: number; wrap: boolean; width: number };
  };
}) {
  return (await postFixture("/fixture/formatting", data)).json();
}

export async function listComments() {
  const response = await fetch("/fixture/comments");
  if (!response.ok)
    return {
      threads: [],
      mentions: {},
      canComment: true,
      canModerate: false,
      userId: "runtime-test",
    };
  return JSON.parse(await response.text(), (key, value: unknown) =>
    key === "createdAt" ? new Date(String(value)) : value,
  ) as unknown;
}

export async function getCommentThread({
  data,
}: {
  data: { projectId: string; threadId: string };
}) {
  const all = (await listComments()) as {
    userId: string;
    canComment: boolean;
    canModerate: boolean;
    mentions?: Record<string, unknown>;
    threads: Array<{ id: string }>;
  };
  return {
    userId: all.userId,
    canComment: all.canComment,
    canModerate: all.canModerate,
    mentions: all.mentions ?? {},
    thread: all.threads.find((item) => item.id === data.threadId) ?? null,
  };
}

export async function listMentionCandidates() {
  // Suites that mention people answer this; the rest have nobody to mention.
  const response = await fetch("/fixture/people");
  return response.ok
    ? response.json<{
        people: { id: string; name: string; image: string | null }[];
      }>()
    : { people: [] };
}
export async function syncScratchpadMentions() {
  return { mentionedUserIds: [], notifiedUserIds: [] };
}
export async function resolveScratchpadMentions() {
  return { mentions: {} };
}
export async function getProjects() {
  const response = await fetch("/fixture/projects");
  if (!response.ok) return { projects: [], nextCursor: null };
  return JSON.parse(await response.text(), (key, value: unknown) =>
    key === "updatedAt" ? new Date(String(value)) : value,
  ) as unknown;
}

export async function listNotifications() {
  return { items: [], unreadCount: 0 };
}
export async function markNotificationRead() {}
export async function markAllNotificationsRead() {}

export async function deleteCommentThread({
  data,
}: {
  data: { threadId: string };
}) {
  await fetch("/fixture/comments/delete-thread", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function updateProjectEngine({
  data,
}: {
  data: { engine: "pdflatex" | "xelatex" | "lualatex" };
}) {
  await postFixture("/fixture/engine", data);
  return data.engine;
}

export async function updateProjectMainFile({
  data,
}: {
  data: { mainFile: string | null };
}) {
  await postFixture("/fixture/main-file", data);
}

async function unavailable() {
  throw new Error("Outside the editor runtime fixture");
}

export {
  unavailable as createCommentThread,
  unavailable as createShareLink,
  unavailable as createProject,
  unavailable as deleteComment,
  unavailable as deleteProject,
  unavailable as grantProjectAccess,
  unavailable as grantTeamAccess,
  unavailable as importGitProject,
  unavailable as updateComment,
  unavailable as listShareLinks,
  unavailable as getProject,
  unavailable as replyToCommentThread,
  unavailable as resolveCommentThread,
  unavailable as revokeProjectAccess,
  unavailable as revokeShareLink,
  unavailable as revokeTeamAccess,
  unavailable as setOrganizationRole,
  unavailable as updateProjectSpelling,
};

export function getAssistantConfiguration() {
  return fetch("/fixture/assistant/configuration");
}

export function listProjectAssistantThreads() {
  return fetch("/fixture/assistant/threads");
}

export function getProjectAssistantThread() {
  return fetch("/fixture/assistant/thread");
}

export async function changeProjectAssistantThread() {
  return Response.json({ ok: true });
}

export async function cancelProjectAssistantRun() {
  return Response.json({ cancelled: false });
}

export function saveAssistantPreferences() {
  return getAssistantConfiguration();
}

export function refreshAssistantUsage() {
  return getAssistantConfiguration();
}

export async function generateCommitMessage() {
  return Response.json({ error: "No commit message fixture" }, { status: 503 });
}

export async function findReference() {
  return { kind: "not-found", message: "No reference fixture" };
}
