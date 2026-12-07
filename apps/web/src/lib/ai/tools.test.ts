import { expect, test } from "bun:test";

import { createDb } from "@texfolia/db";

import type { Auth } from "#/features/auth/auth";

import type { ThreadMode } from "./threads";
import { type AssistantEnv, projectTools } from "./tools.server";

function toolNames({
  canWrite,
  canComment = canWrite,
  mode = "edit",
}: {
  canWrite: boolean;
  canComment?: boolean;
  mode?: ThreadMode;
}) {
  return projectTools({
    db: createDb("postgres://localhost/unused"),
    auth: {} as Auth,
    env: {} as AssistantEnv,
    projectId: crypto.randomUUID(),
    userId: "user",
    canWrite,
    canComment,
    mode,
    headers: new Headers(),
    signal: new AbortController().signal,
  })
    .map((tool): string => tool.name)
    .sort();
}

const readAndResearch = [
  "git_diff",
  "git_status",
  "list_comments",
  "list_files",
  "list_findings",
  "list_skills",
  "lookup_reference",
  "read_compile_logs",
  "read_file",
  "read_finding",
  "read_scratchpad",
  "save_finding",
  "search_project",
  "search_scholarly",
];

const reviewTools = [
  "add_review_comment",
  "reply_review_comment",
  "resolve_review_comment",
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

test("viewers get read and research tools without comment or write tools", () => {
  expect(toolNames({ canWrite: false, canComment: false })).toEqual(
    readAndResearch,
  );
});

test("commenters get review comment tools without write tools", () => {
  expect(toolNames({ canWrite: false, canComment: true })).toEqual(
    [...readAndResearch, ...reviewTools].sort(),
  );
});

test("editors in edit mode get read, research, review, and write tools", () => {
  expect(toolNames({ canWrite: true, canComment: true, mode: "edit" })).toEqual(
    [...readAndResearch, ...reviewTools, ...writeTools].sort(),
  );
});

test("review mode withholds write tools even for editors", () => {
  expect(
    toolNames({ canWrite: true, canComment: true, mode: "review" }),
  ).toEqual([...readAndResearch, ...reviewTools].sort());
});

test("every tool inputSchema converts cleanly to JSON Schema", () => {
  const tools = projectTools({
    db: createDb("postgres://localhost/unused"),
    auth: {} as Auth,
    env: {} as AssistantEnv,
    projectId: crypto.randomUUID(),
    userId: "user",
    canWrite: true,
    canComment: true,
    mode: "edit",
    headers: new Headers(),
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
