import { describe, expect, test } from "bun:test";

import { linesAround } from "#lib/editor/source-annotations.ts";

import { changeIdOf, changesByReply } from "./agent-changes";
import {
  contextAt,
  contextLabel,
  mention,
  messageWithContext,
  skillNames,
} from "./agent-context";

const source = "\nFirst\nSecond\nThird\n";

describe("what a message is about", () => {
  test("is quoted after the message, with its place", () => {
    const from = source.indexOf("Second");
    const about = contextAt("my notes.tex", {
      source,
      from,
      to: source.indexOf("\n", source.indexOf("Third")) + 1,
    });
    expect(contextLabel(about)).toBe("my notes.tex:3–4");
    expect(messageWithContext(" Shorten this ", [about])).toBe(
      'Shorten this\n\nIn @"my notes.tex", lines 3–4:\n```\nSecond\nThird\n```',
    );
  });

  test("a problem needs no message", () => {
    const at = source.indexOf("cond");
    const about = contextAt("main.tex", linesAround(source, at), {
      severity: "error",
      message: "Undefined control sequence",
    });
    expect(messageWithContext("", [about])).toBe(
      "Fix this.\n\nIn @main.tex, line 3, the editor reports this error: Undefined control sequence:\n```\nSecond\n```",
    );
  });

  test("a long selection is named and not quoted", () => {
    const text = "word ".repeat(2000);
    const about = contextAt("main.tex", {
      source: text,
      from: 0,
      to: text.length,
    });
    expect(messageWithContext("Shorten", [about])).toBe(
      "Shorten\n\nIn @main.tex, line 1.",
    );
  });

  test("a fence inside the text does not end the quote", () => {
    const text = "```tex\n\\x\n```";
    const about = contextAt("README.md", { source: text, from: 0, to: 13 });
    expect(messageWithContext("Explain", [about])).toContain(
      `\n\`\`\`\`\n${text}\n\`\`\`\``,
    );
  });

  test("the lines around a position", () => {
    expect(linesAround(source, 0)).toEqual({ source, from: 0, to: 0 });
    expect(linesAround("one", 1)).toEqual({ source: "one", from: 0, to: 3 });
  });

  test("files and skills have names", () => {
    expect(mention("a/b.tex")).toBe("@a/b.tex");
    expect(
      skillNames([
        ".agents/skills/cite/SKILL.md",
        ".agents/skills/cite/assets/SKILL.md",
        "SKILL.md",
      ]),
    ).toEqual(["cite"]);
  });
});

describe("an agent's changes", () => {
  const result = (changeId?: string) => ({
    type: "tool-result" as const,
    toolCallId: "call",
    content: JSON.stringify({ path: "main.tex", changeId }),
    state: "complete" as const,
  });

  test("are named by tool results", () => {
    expect(changeIdOf('{"changeId":"a"}')).toBe("a");
    expect(changeIdOf("not JSON")).toBeUndefined();
    expect(changeIdOf("null")).toBeUndefined();
  });

  test("belong to a reply that may span several messages", () => {
    const replies = changesByReply([
      { id: "1", role: "user", parts: [] },
      { id: "2", role: "assistant", parts: [result("a"), result()] },
      { id: "3", role: "assistant", parts: [result("b")] },
      { id: "4", role: "user", parts: [] },
      { id: "5", role: "assistant", parts: [result("c")] },
    ]);
    expect([...replies]).toEqual([
      ["3", ["a", "b"]],
      ["5", ["c"]],
    ]);
  });
});
