import { describe, expect, test } from "bun:test";

import {
  parsePrompt,
  promptSchema,
  referenceKind,
  serializePrompt,
} from "./prompt-document";

const files = new Set([
  "main.tex",
  "chapters/intro and more.tex",
  ".agents/skills/proofread/SKILL.md",
]);
const kindOf = referenceKind(files);

describe("prompt document", () => {
  test("sends files and skills as fileMention paths", () => {
    const doc = promptSchema.nodes.doc!.create(null, [
      promptSchema.nodes.paragraph!.create(null, [
        promptSchema.nodes.reference!.create({
          path: ".agents/skills/proofread/SKILL.md",
          kind: "skill",
        }),
        promptSchema.text(" fix "),
        promptSchema.nodes.reference!.create({
          path: "chapters/intro and more.tex",
          kind: "file",
        }),
      ]),
      promptSchema.nodes.paragraph!.create(null, promptSchema.text("thanks")),
    ]);

    expect(serializePrompt(doc)).toBe(
      '@.agents/skills/proofread/SKILL.md fix @"chapters/intro and more.tex"\nthanks',
    );
  });

  test("reads known mentions back as chips and keeps the text", () => {
    const text =
      'Fix this problem in @main.tex, line 3\n\nAbout @"chapters/intro and more.tex" and @unknown.tex, mail a@b.c\n@.agents/skills/proofread/SKILL.md';
    const doc = parsePrompt(text, kindOf);

    expect(serializePrompt(doc)).toBe(text);

    const kinds: string[] = [];
    doc.descendants((node) => {
      if (node.type.name === "reference")
        kinds.push(`${node.attrs.kind}:${node.attrs.path}`);
    });

    expect(kinds).toEqual([
      "file:chapters/intro and more.tex",
      "skill:.agents/skills/proofread/SKILL.md",
    ]);
  });

  test("handles an empty prompt", () => {
    expect(serializePrompt(parsePrompt("", kindOf))).toBe("");
  });
});
