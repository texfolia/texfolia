import assert from "node:assert/strict";

import { chromium, type Page } from "playwright";

import { scratchpadId } from "#/lib/collaboration";

import type { RuntimeTest } from "./editor-runtime/browser";
import {
  eventually,
  fixtureProject,
  startWorkspace,
} from "./editor-runtime/harness";
import { pdfFixture } from "./pdf-fixture";

declare global {
  interface Window {
    runtimeTest: RuntimeTest;
  }
}

// The visual (Tiptap) editor of a LaTeX file, the scratchpad and the
// assistant prompt, in the real workspace against a fixture of its network.
const main = String.raw`\documentclass{article}
\usepackage{amsmath} % keep this comment
\begin{document}
\section{Introduction}\label{sec:intro}
Hello world with $E=mc^2$ and \cite{knuth}.

\begin{itemize}
  \item First
  \item Second
\end{itemize}

\begin{equation}
  a^2 + b^2 = c^2
\end{equation}
\end{document}
`;
const notes = "# Plan\n\nAsk @[Ann Lee](mention:user-ann) about **figures**.\n";
const skill = `---
name: proofread
description: Proofread a section.
---
Read carefully.
`;
const { project, rootId, node } = fixtureProject("Visual editor", [
  { name: "main.tex", text: main },
]);
// .agents/skills/proofread/SKILL.md, for the prompt's skill picker.
const folders = [".agents", "skills", "proofread"].reduce<string[]>(
  (ids, name) => {
    const id = crypto.randomUUID();
    project.nodes.push({
      id,
      projectId: project.id,
      parentId: ids.at(-1) ?? rootId,
      name,
      kind: "folder",
    });
    return [...ids, id];
  },
  [],
);
const skillId = crypto.randomUUID();
project.nodes.push({
  id: skillId,
  projectId: project.id,
  parentId: folders.at(-1)!,
  name: "SKILL.md",
  kind: "text",
});
project.sourceContents[skillId] = skill;
project.sourceVersions[skillId] = { objectKey: null, updatedAt: 0 };
const mainId = node("main.tex").id;
const threadId = crypto.randomUUID();

const workspace = await startWorkspace({
  project,
  pdf: pdfFixture,
  handle: (_request, url) => {
    if (url.pathname === "/fixture/people")
      return Response.json({
        people: [
          { id: "user-ann", name: "Ann Lee", image: null },
          { id: "user-bo", name: "Bo Diaz", image: null },
        ],
      });
    if (url.pathname.startsWith("/fixture/assistant/")) {
      const thread = {
        id: threadId,
        title: "Chat",
        model: null,
        updatedAt: new Date().toISOString(),
      };
      if (url.pathname.endsWith("/thread"))
        return Response.json({ thread, messages: [] });
      if (url.pathname.endsWith("/threads"))
        return Response.json({ threads: [thread], more: false });
      return Response.json({
        enabled: true,
        models: [{ id: "model", name: "Model", inputPrice: 0, outputPrice: 0 }],
        defaultModel: "model",
        monthlyCapDollars: 10,
        spentDollars: 0,
        reservedDollars: 0,
        needsReview: false,
        pendingRequests: 0,
      });
    }
    return undefined;
  },
});
const scratchpad = workspace.addDocument(scratchpadId, notes);
const source = () =>
  workspace.documents.get(mainId)?.getText("source").toString() ?? "";

/** Selects text in the visual editor, by the text it shows. */
function select(page: Page, needle: string, length = 0, offset = 0) {
  return page.evaluate(
    ({ needle, length, offset }) => {
      const element = document.querySelector(".rich-text-latex") as
        | (HTMLElement & {
            editor?: {
              state: {
                doc: {
                  descendants: (
                    visit: (
                      node: { isText: boolean; text?: string },
                      pos: number,
                    ) => boolean | void,
                  ) => void;
                };
              };
              commands: {
                focus: () => void;
                setTextSelection: (range: { from: number; to: number }) => void;
              };
            };
          })
        | null;
      const editor = element?.editor;
      if (!editor) throw new Error("No visual editor");
      let found = -1;
      editor.state.doc.descendants((node, pos) => {
        if (found >= 0) return false;
        const at = node.isText ? (node.text ?? "").indexOf(needle) : -1;
        if (at >= 0) found = pos + at;
      });
      if (found < 0) throw new Error(`${needle} is not shown`);
      editor.commands.focus();
      editor.commands.setTextSelection({
        from: found + offset,
        to: found + offset + length,
      });
    },
    { needle, length, offset },
  );
}

const screenshots = process.env.SCREENSHOT_DIR;
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error(error);
  });
  const shot = async (name: string) => {
    if (screenshots)
      await page.screenshot({ path: `${screenshots}/${name}.png` });
  };
  await page.goto(workspace.url);

  console.info("Source stays the default");
  await page.locator('.cm-content[contenteditable="true"]').waitFor();
  assert.equal(await page.locator(".rich-text-latex").count(), 0);

  console.info("Opening the visual editor");
  await page.getByRole("button", { name: "Visual editor" }).click();
  const visual = page.getByRole("textbox", { name: "LaTeX document" });
  await visual.waitFor();
  await visual.getByRole("heading", { name: "Introduction" }).waitFor();
  await visual.locator(".rt-inline[data-kind=math] .katex").first().waitFor();
  assert.equal(
    await visual.locator(".rt-inline[data-kind=cite]").textContent(),
    "[knuth]",
  );
  await visual.locator(".rt-block[data-kind=preamble]").waitFor();
  await visual.locator(".rt-block[data-kind=math] .katex-display").waitFor();
  assert.equal(await visual.locator("li").count(), 2);
  assert.equal(source(), main, "Opening visual mode changes nothing");
  await shot("visual-editor");

  console.info("Typing and formatting write LaTeX");
  await select(page, "Introduction", 0, "Introduction".length);
  await page.keyboard.type(" and scope");
  await eventually(
    () =>
      source().includes("\\section{Introduction and scope}\\label{sec:intro}"),
    true,
    "A heading edit keeps its label",
  );
  await select(page, "Hello");
  await page.keyboard.type("100% & ");
  await eventually(
    () => source().includes("100\\% \\& Hello world"),
    true,
    "Typed special characters are escaped",
  );
  // Apart from the typing, so undo takes back only the bold.
  await page.waitForTimeout(700);
  await select(page, "world", "world".length);
  await page.keyboard.press("Control+b");
  await eventually(
    () => source().includes("\\textbf{world} with $E=mc^2$"),
    true,
    "Bold is \\textbf",
  );
  assert.ok(
    source().startsWith(
      "\\documentclass{article}\n\\usepackage{amsmath} % keep this comment\n",
    ),
    "The preamble and its comment stay",
  );

  console.info("A source-mode collaborator's edit shows up");
  const text = workspace.documents.get(mainId)!.getText("source");
  text.insert(source().indexOf("\\begin{itemize}"), "Peer paragraph.\n\n");
  await visual.getByText("Peer paragraph.").waitFor();

  console.info("Undo follows the shared history");
  await select(page, "Second");
  await page.keyboard.press("Control+z");
  await eventually(
    () => source().includes("\\textbf{world}"),
    false,
    "Undo takes back the bold",
  );
  assert.ok(source().includes("Peer paragraph."), "The peer's edit stays");
  assert.ok(source().includes("100\\% \\& Hello"), "Earlier typing stays");

  console.info("Raw source is edited in place");
  await visual.locator(".rt-block[data-kind=math]").dblclick();
  const raw = visual.locator("textarea.rt-source");
  await raw.fill("\\[ x = 1 \\]");
  await raw.press("Control+Enter");
  await eventually(
    () => source().includes("\\[ x = 1 \\]\n\\end{document}"),
    true,
    "The equation's source is replaced",
  );

  console.info("Two modes edit together");
  const peer = await (
    await browser.newContext({ viewport: { width: 1200, height: 900 } })
  ).newPage();
  peer.setDefaultTimeout(15_000);
  await peer.goto(workspace.url);
  const peerContent = peer.locator('.cm-content[contenteditable="true"]');
  await peerContent.waitFor();
  await peer.evaluate(() => {
    const at = window.runtimeTest.text().indexOf("Peer paragraph.");
    window.runtimeTest.select(at);
  });
  await peer.keyboard.type("From source mode. ");
  await eventually(
    () => source().includes("From source mode. Peer paragraph."),
    true,
    "The peer's typing reaches the server",
  );
  // The text as shown, without collaborators' name labels.
  const shown = () =>
    visual.evaluate((element) => {
      const copy = element.cloneNode(true) as HTMLElement;
      for (const label of copy.querySelectorAll(".rt-remote-name"))
        label.remove();
      return copy.textContent ?? "";
    });
  await eventually(
    async () => (await shown()).includes("From source mode. Peer paragraph."),
    true,
    "The peer's typing shows in visual mode",
  );
  // Each sees the other's cursor.
  await visual.locator(".rt-remote-caret").waitFor();
  await select(page, "First", 0, 2);
  await peer.locator(".cm-ySelectionCaret").waitFor();
  await peer.close();

  console.info("Back to source");
  await page.getByRole("button", { name: "Source editor" }).click();
  await page.locator('.cm-content[contenteditable="true"]').waitFor();
  assert.equal(await page.evaluate(() => window.runtimeTest.text()), source());

  console.info("The scratchpad is rich text with mentions");
  await page.getByRole("button", { name: "Open scratchpad" }).click();
  const notesEditor = page.getByRole("textbox", { name: "Scratchpad" });
  await notesEditor.waitFor();
  await notesEditor.getByRole("heading", { name: "Plan" }).waitFor();
  assert.equal(
    await notesEditor.locator(".rt-mention").textContent(),
    "@Ann Lee",
  );
  assert.equal(await notesEditor.locator("strong").textContent(), "figures");
  await notesEditor.locator("strong").click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Thanks @Bo");
  await page
    .getByRole("listbox", { name: "People" })
    .getByRole("option", { name: "Bo Diaz" })
    .waitFor();
  await shot("scratchpad-mention");
  await page.keyboard.press("Enter");
  await eventually(
    () => scratchpad.getText("source").toString(),
    "# Plan\n\nAsk @[Ann Lee](mention:user-ann) about **figures**. Thanks @[Bo Diaz](mention:user-bo) \n",
    "A mention is stored as a token",
  );

  console.info("The prompt picks files and skills");
  // The agents sidebar is open by default.
  const prompt = page.getByRole("textbox", { name: "Message the assistant" });
  await prompt.click();
  await page.keyboard.type("Use /proo");
  const skills = page.getByRole("listbox", { name: "Skills" });
  await skills.getByRole("option", { name: /proofread/ }).waitFor();
  await shot("prompt-skills");
  assert.equal(
    await prompt.getAttribute("aria-controls"),
    await skills.getAttribute("id"),
  );
  await page.keyboard.press("Enter");
  await page.keyboard.type("on @mai");
  await page
    .getByRole("listbox", { name: "Project files" })
    .getByRole("option", { name: "main.tex" })
    .waitFor();
  await page.keyboard.press("Tab");
  await page.keyboard.type("x");
  await page.keyboard.press("Escape");
  const message = () =>
    page.locator("form[data-message]").getAttribute("data-message");
  await eventually(
    message,
    "Use @.agents/skills/proofread/SKILL.md on @main.tex x",
    "Chips send as paths",
  );
  assert.equal(await prompt.locator(".rt-reference").count(), 2);
  await shot("prompt-chips");

  assert.deepEqual(errors, []);
  console.info("Visual editor passed");
} finally {
  await browser.close();
  await workspace.stop();
}
