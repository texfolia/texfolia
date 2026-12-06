import assert from "node:assert/strict";

import { chromium, type Page } from "playwright";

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
    startedWorkers: { url: string; terminated: boolean }[];
    /** How often each component rendered, counted by `componentRenders`. */
    componentRenders: Record<string, number>;
  }
}

/**
 * Counts each component's renders, as React DevTools does: React reports
 * every commit to this hook, and a component rendered when its fiber
 * performed work. Subtrees that bailed out keep their child fibers, so the
 * walk skips them.
 */
function componentRenders() {
  type Fiber = {
    tag: number;
    type: unknown;
    flags: number;
    child: Fiber | null;
    sibling: Fiber | null;
    alternate: Fiber | null;
  };
  const performedWork = 1;
  // Function, class, forwardRef, memo and simple memo components.
  const components = new Set([0, 1, 11, 14, 15]);
  const counts: Record<string, number> = {};
  window.componentRenders = counts;
  const name = (type: unknown): string | undefined => {
    if (!type) return undefined;
    if (typeof type === "function")
      return (
        (type as { displayName?: string }).displayName ??
        (type as { name?: string }).name
      );
    const inner = type as { type?: unknown; render?: unknown };
    return name(inner.type ?? inner.render);
  };
  const count = (fiber: Fiber) => {
    const key = name(fiber.type);
    if (key) counts[key] = (counts[key] ?? 0) + 1;
  };
  const mounted = (fiber: Fiber | null) => {
    for (let node = fiber; node; node = node.sibling) {
      if (components.has(node.tag)) count(node);
      mounted(node.child);
    }
  };
  const updated = (next: Fiber, previous: Fiber) => {
    if (components.has(next.tag) && next.flags & performedWork) count(next);
    if (next.child === previous.child) return;
    for (let child = next.child; child; child = child.sibling)
      if (child.alternate) updated(child, child.alternate);
      else {
        if (components.has(child.tag)) count(child);
        mounted(child.child);
      }
  };
  const noop = () => {};
  Object.assign(window, {
    __REACT_DEVTOOLS_GLOBAL_HOOK__: {
      supportsFiber: true,
      renderers: new Map(),
      inject: () => 1,
      checkDCE: noop,
      onScheduleFiberRoot: noop,
      onCommitFiberUnmount: noop,
      onPostCommitFiberRoot: noop,
      onCommitFiberRoot(_id: number, root: { current: Fiber }) {
        const current = root.current;
        if (current.alternate) updated(current, current.alternate);
        else mounted(current.child);
      },
    },
  });
}

// Runs the real workspace in a browser, against a fixture of its network.
const main = String.raw`\documentclass{article}
\begin{document}
\section{First}
\begin{itemize}
\item Main
\end{itemize}
\section{Second}
\end{document}
`;
const chapter = String.raw`\begin{itemize}
\item Chapter
\end{itemize}
`;
const { project, rootId, node } = fixtureProject("Editor runtime", [
  { name: "main.tex", text: main },
  { name: "chapter.tex", text: chapter },
]);
const projectId = project.id;
const mainNode = node("main.tex");
let pdfRequests = 0;
let changeReports = 0;
const workspace = await startWorkspace({
  project,
  pdf: () => {
    pdfRequests++;
    return pdfFixture();
  },
  handle: (request, url) => {
    if (request.method === "POST" && url.searchParams.get("changed") === "1")
      changeReports++;
    return undefined;
  },
});
const { documents } = workspace;

const text = (page: Page) => page.evaluate(() => window.runtimeTest.text());
const workers = (page: Page, name: string) =>
  page.evaluate(
    (name) =>
      window.startedWorkers.filter(({ url }) => url.includes(name)).length,
    name,
  );
const layout = (page: Page) =>
  page.evaluate(
    (key) => localStorage.getItem(key) ?? "",
    `texfolia.workspace.layout.v1:runtime-test:${projectId}`,
  );

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error(error);
  });
  await page.addInitScript(componentRenders);
  await page.addInitScript(() => {
    window.startedWorkers = [];
    const Native = Worker;
    window.Worker = class extends Native {
      private entry = { url: "", terminated: false };
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.entry.url = String(url);
        window.startedWorkers.push(this.entry);
      }
      override terminate() {
        this.entry.terminated = true;
        super.terminate();
      }
    };
  });
  await page.goto(workspace.url);
  const content = page.locator('.cm-content[contenteditable="true"]');
  await content.waitFor();
  const status = page.getByLabel("Workspace status");
  const sidebar = (name: string) =>
    page
      .getByRole("toolbar", { name: "Right sidebar views" })
      .getByRole("button", { name, exact: true });

  /** Runs a command of the Edit menu. */
  const menuCommand = async (name: string) => {
    await page
      .locator('[data-slot="menubar-trigger"]')
      .filter({ hasText: /^Edit$/ })
      .click();
    await page.getByRole("menuitem", { name, exact: true }).focus();
    await page.keyboard.press("Enter");
  };
  /** Runs a command of the editor's context menu. */
  const contextCommand = async (name: string) => {
    await content.dispatchEvent("contextmenu", {
      button: 2,
      clientX: 400,
      clientY: 300,
    });
    await page.getByRole("menuitem", { name, exact: true }).focus();
    await page.keyboard.press("Enter");
  };

  console.info("Checking the file tree's one context menu");
  const tree = page.getByRole("tree", { name: "Project files" });
  await tree.waitFor({ state: "attached" });
  assert.equal(
    await tree.locator("[data-slot=context-menu-trigger]").count(),
    0,
    "File rows share the tree's context menu",
  );
  assert.equal(
    await page
      .locator("[data-slot=context-menu-trigger]")
      .filter({ has: tree })
      .count(),
    1,
    "One context menu serves the file tree",
  );

  console.info("Checking that typing only renders what shows it");
  await page.evaluate(() => window.runtimeTest.select(0));
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.runtimeTest.takeRendered());
  for (let index = 0; index < 40; index++)
    await page.keyboard.press("ArrowRight");
  await status.getByText("Ln 2, Col 17").waitFor();
  const moved = await page.evaluate(() => window.runtimeTest.takeRendered());
  console.info(
    `40 cursor moves: ${moved.commits} commits, ${moved.ms.toFixed(1)} ms`,
  );
  // Rendering the workspace for each move takes several times this.
  assert(moved.ms < 100, "A moving cursor must not render the workspace");
  await page.evaluate(() => window.runtimeTest.select(0));
  // The first edit makes the PDF out of date, which the workspace shows.
  await page.keyboard.type("%");
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.runtimeTest.takeRendered());
  const reportsBefore = changeReports;
  const takeRenders = () =>
    page.evaluate(() => {
      const taken = { ...window.componentRenders };
      for (const key of Object.keys(window.componentRenders))
        delete window.componentRenders[key];
      return taken;
    });
  await takeRenders();
  // Pauses longer than the text and report delays, as a person types.
  for (const words of [" forty characters", " of ordinary", " typing xx"]) {
    await page.keyboard.type(words, { delay: 10 });
    await page.waitForTimeout(400);
  }
  // Long enough for the analysis to report the new text.
  await page.waitForTimeout(1000);
  const typed = await page.evaluate(() => window.runtimeTest.takeRendered());
  const renders = await takeRenders();
  console.info(
    `39 keystrokes: ${typed.commits} commits, ${typed.ms.toFixed(1)} ms`,
  );
  for (const component of [
    "ProjectWorkspace",
    "FileEditor",
    "DocumentEditor",
    "Editor",
    "ProjectSidebar",
    "ProjectFileTree",
  ])
    assert.equal(
      renders[component] ?? 0,
      0,
      `Typing renders ${component}: ${JSON.stringify(renders)}`,
    );
  assert.equal(
    changeReports - reportsBefore,
    0,
    "Edits after the first don't report the out-of-date PDF again",
  );
  assert(changeReports > 0, "The first edit reports the out-of-date PDF");
  await page.keyboard.press("Enter");

  console.info("Checking undo across settings and access changes");
  await page.waitForTimeout(600);
  const before = await text(page);
  await page.keyboard.type("AAA");
  // Word wrap is a setting; it must not disturb the document's binding.
  const wrapped = () => page.locator(".cm-content.cm-lineWrapping").count();
  const wrapping = await wrapped();
  await menuCommand("Wrap lines");
  await eventually(async () => (await wrapped()) !== wrapping, true, "Wrap");
  await content.focus();
  await page.keyboard.press("Control+Z");
  await eventually(() => text(page), before, "Undo after a setting changes");
  project.canWrite = false;
  await page.evaluate(() => window.runtimeTest.refresh());
  await page.locator('.cm-content[contenteditable="false"]').waitFor();
  project.canWrite = true;
  await page.evaluate(() => window.runtimeTest.refresh());
  await content.waitFor();
  await page.evaluate(() => window.runtimeTest.select(0));
  await page.waitForTimeout(600);
  await page.keyboard.type("BBB");
  await eventually(
    async () => (await text(page)).startsWith("BBB"),
    true,
    "Typing after access returns",
  );
  await page.keyboard.press("Control+Z");
  await eventually(() => text(page), before, "Undo after access returns");
  await eventually(
    () => documents.get(mainNode.id)?.getText("source").toString(),
    before,
    "The room has the same text",
  );

  console.info("Checking cut and paste");
  await page.evaluate(() => window.runtimeTest.select(0, 7));
  await contextCommand("Cut");
  await eventually(() => text(page), before.slice(7), "Cut");
  await contextCommand("Paste");
  await eventually(() => text(page), before, "Paste");
  // Hold both clipboard read paths until the selection changes.
  const clipboardRead = await page.evaluateHandle(() => {
    const clipboard = navigator.clipboard;
    const { read, readText } = clipboard;
    const pending = Promise.withResolvers<void>();
    let started = false;
    clipboard.read = async () => {
      started = true;
      await pending.promise;
      return read.call(clipboard);
    };
    clipboard.readText = async () => {
      started = true;
      await pending.promise;
      return readText.call(clipboard);
    };
    return {
      get started() {
        return started;
      },
      release() {
        clipboard.read = read;
        clipboard.readText = readText;
        pending.resolve();
      },
    };
  });
  await page.evaluate(() => window.runtimeTest.select(0));
  await contextCommand("Paste");
  await page.waitForFunction((read) => read.started, clipboardRead);
  await page.evaluate(() => window.runtimeTest.select(3, 9));
  await clipboardRead.evaluate(({ release }) => release());
  await clipboardRead.dispose();
  await page
    .locator('[data-slot="toast"]')
    .filter({ hasText: "The selection changed before the text was pasted" })
    .waitFor();
  assert.equal(await text(page), before, "A late paste replaces nothing else");

  console.info("Checking the outline and search");
  await sidebar("Outline").click();
  const outline = page.getByRole("navigation", { name: "Document outline" });
  await outline.getByRole("button", { name: "Second" }).waitFor();
  await page.evaluate(() => {
    const at = window.runtimeTest.text().indexOf("\\section{Second}");
    window.runtimeTest.select(at);
  });
  // Not typed key by key, so that closing brackets are not completed.
  await page.keyboard.insertText("\\section{Inserted} ");
  await outline.getByRole("button", { name: "Inserted" }).waitFor();
  await sidebar("Search").click();
  await page.getByLabel("Search project files").fill("Inserted");
  await page.getByText("1 result in 1 file").waitFor();
  await page.evaluate(() => {
    const text = window.runtimeTest.text();
    window.runtimeTest.select(text.indexOf("\\end{document}"));
  });
  await page.keyboard.insertText("Inserted ");
  await page.getByText("2 results in 1 file").waitFor();

  console.info("Checking project problems");
  await page.keyboard.insertText("\\cite{nowhere} ");
  const problemsButton = status.getByRole("button", { name: /^Problems \(/ });
  await problemsButton.click();
  const problems = page.getByRole("region", { name: "LaTeX problems" });
  await problems.getByText("Unknown citation “nowhere”").waitFor();
  await problems
    .getByRole("button", { name: "Add reference", exact: true })
    .waitFor();
  await problemsButton.click();
  await problems.waitFor({ state: "detached" });

  console.info("Checking workers");
  assert.equal(await workers(page, "analysis.worker"), 1);
  for (const name of ["a.tex", "b.tex"])
    await page.evaluate(
      ({ name, parentId }) =>
        window.runtimeTest.create({ parentId, name, kind: "text" }),
      { name, parentId: rootId },
    );
  await page.waitForTimeout(500);
  assert.equal(
    await workers(page, "analysis.worker"),
    1,
    "Adding files keeps the analysis worker",
  );
  await sidebar("Files").click();
  for (const [name, formatted] of [
    ["main.tex", "\n  \\item Main"],
    ["chapter.tex", "\n  \\item Chapter"],
  ] as const) {
    await page.getByRole("treeitem", { name, exact: true }).dblclick();
    await page.getByRole("tab", { name: new RegExp(`^${name}`) }).waitFor();
    await content.waitFor();
    await menuCommand("Format document");
    await eventually(
      async () => (await text(page)).includes(formatted),
      true,
      `${name} is formatted`,
    );
  }
  assert.equal(await workers(page, "format.worker"), 1, "One format worker");

  console.info("Checking the layout and the PDF");
  await page.waitForTimeout(500);
  const saved = await layout(page);
  const handle = page.getByRole("separator", { name: "Resize right sidebar" });
  const box = await handle.boundingBox();
  assert(box);
  await page.mouse.move(box.x + 1, box.y + 200);
  await page.mouse.down();
  for (let step = 1; step <= 20; step++)
    await page.mouse.move(box.x - step * 4, box.y + 200);
  assert.equal(await layout(page), saved, "Nothing is written during a drag");
  await page.mouse.up();
  await eventually(
    async () => (await layout(page)) !== saved,
    true,
    "The layout is written after a drag",
  );
  assert.equal(pdfRequests, 1, "The shared PDF loads once");
  await page.getByRole("treeitem", { name: "out", exact: true }).click();
  await page.getByRole("treeitem", { name: "output.pdf", exact: true }).click();
  await page.locator(".react-pdf__Page__canvas").waitFor();
  assert.equal(pdfRequests, 1, "Its tab does not load it again");
  await sidebar("Search").click();
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  assert.match(await layout(page), /"rightView":"search"/);
  assert.deepEqual(errors, []);
  console.info("Editor runtime passed");
} finally {
  await browser.close();
  await workspace.stop();
}
