import { afterEach, expect, test } from "bun:test";

import { createAgent } from "@ui-sdk/solid/agent";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";

import type { CollaborativeFile } from "~/lib/collaboration/file";

import { createSignal, render } from "../../../test/solid-dom";
import type { EditorActions } from "./editor-actions";

const { default: VisualEditor } = await import("./visual-editor");
const { EditorActionsToolbar } = await import("./editor-actions-toolbar");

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

function mountVisualEditor(
  file: CollaborativeFile,
  onError: (error: string) => void,
) {
  const target = document.createElement("div");
  host = target;
  document.body.appendChild(target);
  dispose = render(() => {
    const [actions, setActions] = createSignal<EditorActions>({});
    return [
      EditorActionsToolbar({
        action: (id) => actions()[id],
        run: (id) => actions()[id]?.run(),
      }),
      VisualEditor({
        file,
        path: "main.tex",
        mode: "latex",
        onError,
        registerActions: (current) => {
          setActions(current);
          return () => setActions({});
        },
      }),
    ];
  }, target);
  return target;
}

test("visual mode starts formatting in the body of a complete LaTeX file", async () => {
  const { file, text } = createMockFile(
    String.raw`\documentclass{article}\begin{document}Hello.\end{document}`,
  );
  const errors: string[] = [];
  const target = mountVisualEditor(file, (error) => errors.push(error));
  await Promise.resolve();
  await Promise.resolve();

  expect(target.querySelector(".ProseMirror p")?.textContent).toBe("Hello.");

  const section = await agent.act({
    steps: [{ ref: "Section", action: "press" }],
  });

  expect(section.ok, section.error?.message).toBe(true);
  expect(errors).toEqual([]);
  expect(text.toString()).toBe(
    String.raw`\documentclass{article}\begin{document}\section{Hello.}\end{document}`,
  );
});

test("an agent can inspect and operate every ui-sdk control in VisualEditor", async () => {
  const { file, text } = createMockFile("Hello world.\n");

  mountVisualEditor(file, () => {});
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

  expect(components.map((entry) => entry.label)).toContain("Editor actions");

  const labels = Array.from(host?.querySelectorAll("button") ?? [], (button) =>
    button.getAttribute("aria-label"),
  );

  for (const label of [
    "Bold",
    "Italic",
    "Code",
    "Paragraph",
    "Section",
    "Subsection",
  ]) {
    expect(labels, `${label} is missing from the toolbar`).toContain(label);
  }

  const toSection = await agent.act({
    steps: [{ ref: "Section", action: "press" }],
  });

  expect(toSection.ok, toSection.error?.message).toBe(true);
  expect(text.toString()).toBe("\\section{Hello world.}\n");

  const toParagraph = await agent.act({
    steps: [{ ref: "Paragraph", action: "press" }],
  });

  expect(toParagraph.ok, toParagraph.error?.message).toBe(true);
  expect(text.toString()).toBe("Hello world.\n");
});
