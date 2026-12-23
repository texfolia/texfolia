import { afterEach, describe, expect, spyOn, test } from "bun:test";

import { EventType, type StreamChunk } from "@tanstack/ai";

import { approvalChange } from "./agent-approval";
import { suggestCommitMessage } from "./agent-chat";
import { readOnlyPermissions } from "./agent-settings";

const run = { threadId: "thread", runId: "run" };

function reply(chunks: StreamChunk[]) {
  return new Response(
    chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

const say = (messageId: string, delta: string): StreamChunk[] => [
  { type: EventType.TEXT_MESSAGE_START, messageId, role: "assistant" },
  { type: EventType.TEXT_MESSAGE_CONTENT, messageId, delta },
  { type: EventType.TEXT_MESSAGE_END, messageId },
];

describe("suggested commit messages", () => {
  const fetching = spyOn(globalThis, "fetch");
  afterEach(() => fetching.mockReset());

  test("come from the last answer of a read-only run", async () => {
    fetching.mockResolvedValue(
      reply([
        { type: EventType.RUN_STARTED, ...run },
        ...say("a", "Let me look at the changes."),
        {
          type: EventType.TOOL_CALL_START,
          toolCallId: "call",
          toolCallName: "git_diff",
        },
        { type: EventType.TOOL_CALL_END, toolCallId: "call" },
        {
          type: EventType.TOOL_CALL_RESULT,
          messageId: "b",
          toolCallId: "call",
          content: "+ text",
        },
        ...say("c", "Add an introduction\n"),
        { type: EventType.RUN_FINISHED, ...run, finishReason: "stop" },
      ]),
    );
    expect(await suggestCommitMessage("project")).toBe("Add an introduction");
    expect(fetching).toHaveBeenCalledTimes(1);
    const [url, init] = fetching.mock.calls[0]!;
    expect(url).toBe("/api/ai/project");
    expect(JSON.parse(String(init!.body)).forwardedProps).toMatchObject({
      mode: "review",
      visibility: "private",
      permissions: readOnlyPermissions,
    });
  });

  test("report a run that fails or says nothing", async () => {
    fetching.mockResolvedValueOnce(
      reply([
        { type: EventType.RUN_STARTED, ...run },
        { type: EventType.RUN_ERROR, message: "No allowance left" },
      ]),
    );
    await expect(suggestCommitMessage("project")).rejects.toThrow(
      "No allowance left",
    );
    fetching.mockResolvedValueOnce(
      reply([
        { type: EventType.RUN_STARTED, ...run },
        { type: EventType.RUN_FINISHED, ...run, finishReason: "stop" },
      ]),
    );
    await expect(suggestCommitMessage("project")).rejects.toThrow(
      "did not suggest",
    );
  });
});

describe("approval previews", () => {
  test("show every passage an edit changes", () => {
    const { path, passages } = approvalChange("edit_file", {
      path: "main.tex",
      edits: [
        { oldText: "a\nb\n", newText: "a\nc\n" },
        { oldText: "end", newText: "" },
      ],
    });
    expect(path).toBe("main.tex");
    expect(
      passages.map((passage) =>
        passage.map(({ added, removed, value }) => [
          added ? "+" : removed ? "-" : " ",
          value,
        ]),
      ),
    ).toEqual([
      [
        [" ", "a\n"],
        ["-", "b\n"],
        ["+", "c\n"],
      ],
      [["-", "end"]],
    ]);
  });

  test("compare a replacement with the current file", () => {
    const { revision, passages } = approvalChange(
      "replace_file",
      { path: "main.tex", content: "same\nnew\n", revision: "r1" },
      "same\nold\n",
    );
    expect(revision).toBe("r1");
    expect(
      passages[0]!.filter(({ added, removed }) => added || removed),
    ).toHaveLength(2);
  });

  test("list the inputs of any other call", () => {
    expect(
      approvalChange("move_file", { path: "a.tex", newPath: "b.tex" }),
    ).toMatchObject({ path: "a.tex", details: [["newPath", "b.tex"]] });
    expect(
      approvalChange("create_file", {
        path: "figure.png",
        content: "AAAA",
        encoding: "base64",
      }).details,
    ).toEqual([
      ["content", "AAAA"],
      ["encoding", "base64"],
    ]);
  });
});
