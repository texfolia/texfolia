import { expect, test } from "bun:test";

import { createDb } from "~/db";

import type { ThreadMode } from "./threads";
import { type AssistantEnv, projectTools } from "./tools.server";

function toolNames({
  canWrite,
  mode = "edit",
}: {
  canWrite: boolean;
  mode?: ThreadMode;
}) {
  return projectTools({
    db: createDb("postgres://localhost/unused"),
    env: {} as AssistantEnv,
    projectId: crypto.randomUUID(),
    userId: "user",
    canWrite,
    mode,
    userName: "User",
    agentName: "Texfolia assistant",
    signal: new AbortController().signal,
  })
    .map((tool): string => tool.name)
    .sort();
}

const readAndResearch = [
  "git_diff",
  "git_status",
  "list_files",
  "list_skills",
  "lookup_reference",
  "read_compile_logs",
  "read_file",
  "search_project",
  "search_scholarly",
];

const writeTools = [
  "compile",
  "create_file",
  "delete_file",
  "edit_file",
  "git_checkout",
  "git_commit",
  "git_create_branch",
  "git_pull",
  "git_push",
  "rename_file",
];

test("viewers get read and research tools without write tools", () => {
  expect(toolNames({ canWrite: false })).toEqual(readAndResearch);
});

test("editors in edit mode get read, research, and write tools", () => {
  expect(toolNames({ canWrite: true, mode: "edit" })).toEqual(
    [...readAndResearch, ...writeTools].sort(),
  );
});

test("review mode withholds write tools even for editors", () => {
  expect(toolNames({ canWrite: true, mode: "review" })).toEqual(
    readAndResearch,
  );
});

test("every tool inputSchema converts cleanly to JSON Schema", () => {
  const tools = projectTools({
    db: createDb("postgres://localhost/unused"),
    env: {} as AssistantEnv,
    projectId: crypto.randomUUID(),
    userId: "user",
    canWrite: true,
    mode: "edit",
    userName: "User",
    agentName: "Texfolia assistant",
    signal: new AbortController().signal,
  });
  for (const tool of tools) {
    const schema = tool.inputSchema as {
      "~standard"?: {
        jsonSchema?: { input?: (opts: { target: string }) => unknown };
      };
    };
    const jsonSchema = schema["~standard"]?.jsonSchema?.input?.({
      target: "draft-2020-12",
    });

    expect(jsonSchema).toBeTruthy();
  }
});
