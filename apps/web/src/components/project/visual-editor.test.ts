import { afterEach, expect, test } from "bun:test";

import { createAgent } from "@ui-sdk/solid/agent";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import type { CollaborativeFile } from "~/lib/collaboration/file";

import { render } from "../../../test/solid-dom";

const { default: VisualEditor } = await import("./visual-editor");

const agent = createAgent();

let dispose: (() => void) | undefined;
let host: HTMLDivElement | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  host?.remove();
  host = undefined;
});

function createMockFile(initial: string) {
  const doc = new Y.Doc();
  const text = doc.getText("source");
  text.insert(0, initial);
  const undoManager = new Y.UndoManager(text);
  const awareness = new Awareness(doc);
  const file = {
    nodeId: "node-1",
    doc,
    text,
    undoManager,
    awareness,
    getStatus: () => ({
      ready: true,
      connected: true,
      canWrite: true,
      error: "",
      people: [],
    }),
    whenReady: () => Promise.resolve(),
    subscribe: () => () => {},
  } as unknown as CollaborativeFile;
  return { file, doc, text };
}

test("an agent can inspect and operate every ui-sdk control in VisualEditor", async () => {
  const { file, text } = createMockFile("Hello world.\n");

  host = document.createElement("div");
  document.body.appendChild(host);
  dispose = render(
    () =>
      VisualEditor({
        file,
        path: "main.tex",
        mode: "latex",
        onError: () => {},
      }),
    host,
  );

  await Promise.resolve();
  await Promise.resolve();

  const components = agent
    .snapshot()
    .filter((entry) => !entry.offPage && entry.component !== "more");

  for (const entry of components) {
    expect(
      entry.label,
      `${entry.component} ${entry.ref} has no name`,
    ).toBeTruthy();
  }

  const labels = components.map((entry) => entry.label);

  for (const label of [
    "Visual formatting",
    "Text formatting",
    "Bold",
    "Italic",
    "Code",
    "Block style",
    "Paragraph",
    "Section",
    "Subsection",
  ]) {
    expect(labels, `${label} is missing from the snapshot`).toContain(label);
  }

  const toSection = await agent.act({
    steps: [{ ref: "Section", action: "toggle" }],
  });

  expect(toSection.ok, toSection.error?.message).toBe(true);
  expect(text.toString()).toBe("\\section{Hello world.}\n");

  const toParagraph = await agent.act({
    steps: [{ ref: "Paragraph", action: "toggle" }],
  });

  expect(toParagraph.ok, toParagraph.error?.message).toBe(true);
  expect(text.toString()).toBe("Hello world.\n");
});
