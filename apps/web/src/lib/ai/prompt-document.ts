import { type Extensions, getSchema, Node } from "@tiptap/core";
import type { Node as ProseMirrorNode, Schema } from "@tiptap/pm/model";

import { fileMention } from "./editor";
import { skillFolderName } from "./skills";

/**
 * The assistant prompt as rich text. Files and skills are chips, which a
 * message sends as plain `fileMention` paths, so the message stays a string
 * and the assistant reads either with `read_file`.
 */

export type ReferenceKind = "file" | "skill";

export const PromptDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "paragraph+",
});

export const PromptParagraph = Node.create({
  name: "paragraph",
  content: "inline*",
  priority: 1000,
  parseHTML: () => [{ tag: "p" }],
  renderHTML: () => ["p", 0],
});

export const PromptText = Node.create({ name: "text", group: "inline" });

/** A project file or Agent Skill, named by its path. */
export const PromptReference = Node.create({
  name: "reference",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    path: { default: "", rendered: false },
    kind: { default: "file", rendered: false },
  }),
  parseHTML: () => [
    {
      tag: "span[data-reference]",
      getAttrs: (element) => ({
        path: element.getAttribute("data-reference") ?? "",
        kind: element.getAttribute("data-kind") ?? "file",
      }),
    },
  ],
  renderHTML: ({ node }) => {
    const path = String(node.attrs.path);
    const skill = node.attrs.kind === "skill";
    return [
      "span",
      {
        class: "rt-reference",
        "data-reference": path,
        "data-kind": node.attrs.kind,
        title: path,
      },
      skill ? `/${skillFolderName(path) ?? path}` : `@${path}`,
    ];
  },
  renderText: ({ node }) => fileMention(String(node.attrs.path)),
});

export const promptExtensions: Extensions = [
  PromptDocument,
  PromptParagraph,
  PromptText,
  PromptReference,
];

export const promptSchema = getSchema(promptExtensions);

/** The message a prompt sends. */
export function serializePrompt(doc: ProseMirrorNode) {
  const lines: string[] = [];
  doc.forEach((paragraph) => {
    let line = "";
    paragraph.forEach((node) => {
      if (node.isText) line += node.text ?? "";
      else if (node.type.name === "reference")
        line += fileMention(String(node.attrs.path));
    });
    lines.push(line);
  });
  return lines.join("\n");
}

const mentionPattern = /(^|[\s(])@(?:"([^"\n]+)"|([^\s"@]+))/g;

/**
 * A prompt document for some text, such as Fix with AI's request. Mentions
 * of known paths become chips; anything else stays text, so the message is
 * unchanged.
 */
export function parsePrompt(
  text: string,
  kindOf: (path: string) => ReferenceKind | null,
  schema: Schema = promptSchema,
) {
  const paragraphs = text.split("\n").map((line) => {
    const nodes: ProseMirrorNode[] = [];
    let cursor = 0;
    for (const match of line.matchAll(mentionPattern)) {
      const path = match[2] ?? match[3] ?? "";
      const kind = kindOf(path);
      // Only the exact form `fileMention` writes, so the text round-trips.
      if (
        !kind ||
        `@${match[2] !== undefined ? `"${path}"` : path}` !== fileMention(path)
      )
        continue;
      const start = (match.index ?? 0) + (match[1]?.length ?? 0);
      if (start > cursor) nodes.push(schema.text(line.slice(cursor, start)));
      nodes.push(schema.nodes.reference!.create({ path, kind }));
      cursor = (match.index ?? 0) + match[0].length;
    }
    if (cursor < line.length) nodes.push(schema.text(line.slice(cursor)));
    return schema.nodes.paragraph!.create(null, nodes);
  });
  return schema.nodes.doc!.create(null, paragraphs);
}

/** Whether a path is a file or a skill the prompt can name. */
export function referenceKind(files: ReadonlySet<string>) {
  return (path: string): ReferenceKind | null =>
    files.has(path) ? (skillFolderName(path) ? "skill" : "file") : null;
}
