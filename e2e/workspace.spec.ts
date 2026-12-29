/// <reference lib="dom" />

import { readFile } from "node:fs/promises";

import type { WebSocketRoute } from "@playwright/test";

import {
  article,
  compile,
  createProject,
  expect,
  fileTree,
  newFile,
  openPanel,
  openTab,
  runCommand,
  saved,
  test,
  treeMenu,
} from "./support.ts";

test.beforeEach(({ account: _account }) => {});

const sentence = "A sentence to work on.";

test("files stay read-only until they sync, then edits reach every tab", async ({
  page,
  context,
}) => {
  const editor = await createProject(page, "Synced");
  const initial = await editor.innerText();
  const peer = await context.newPage();
  const release = Promise.withResolvers<void>();
  await peer.routeWebSocket(
    /\/api\/collaboration\/[^/]+\/[0-9a-f-]+(?:\?|$)/i,
    (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        void release.promise.then(() => socket.send(message));
      });
    },
  );
  await peer.goto(page.url(), { waitUntil: "networkidle" });
  const peerEditor = peer.getByLabel("Source for main.tex");
  await expect(
    peer.getByText("Connecting to the collaborative editor…"),
  ).toBeVisible();
  await expect(peerEditor).toHaveCount(0);
  release.resolve();
  await expect(peerEditor).toBeVisible();
  expect(await peerEditor.innerText()).toBe(initial);

  await editor.fill(article(sentence));
  await expect(peerEditor).toContainText(sentence);
});

test("edits made while disconnected merge after reconnecting", async ({
  page,
  context,
}) => {
  const editor = await createProject(page, "Reconnected", article(sentence));
  const peer = await openTab(context, page);
  const peerEditor = peer.getByLabel("Source for main.tex");
  await expect(peerEditor).toContainText(sentence);

  // Closing every socket and refusing new ones leaves this tab offline.
  let online = true;
  const sockets: WebSocketRoute[] = [];
  await page.routeWebSocket(/\/api\/collaboration\//, (socket) => {
    if (!online) return void socket.close();
    sockets.push(socket, socket.connectToServer());
  });
  await page.reload();
  await expect(editor).toContainText(sentence);
  online = false;
  await Promise.all(sockets.map((socket) => socket.close()));
  await editor.locator(".cm-line").nth(2).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Written offline.");
  await peerEditor.locator(".cm-line").nth(2).click();
  await peer.keyboard.press("Home");
  await peer.keyboard.type("Written online. ");
  await expect(editor).not.toContainText("Written online.");

  online = true;
  for (const tab of [editor, peerEditor]) {
    const line = tab.locator(".cm-line").nth(2);
    // A caret from the other tab can sit between these.
    await expect(line).toContainText("Written online.");
    await expect(line).toContainText(`${sentence} Written offline.`);
  }
});

test("a compiled PDF reaches other tabs and links to its source both ways", async ({
  page,
  context,
}) => {
  const maps: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/synctex/")) maps.push(request.url());
  });
  const editor = await createProject(page, "Compiled", article(sentence));
  const peer = await openTab(context, page);
  await compile(page);
  const canvas = page.getByLabel("PDF page 1", { exact: true });
  await expect(canvas).toBeVisible();

  const peerPdf = fileTree(peer).getByRole("treeitem", {
    name: /^main\.pdf\b/,
  });
  const peerCanvas = peer.getByLabel("PDF page 1", { exact: true });
  await peerPdf.click();
  await expect(peerCanvas).toBeVisible();
  await peer.reload();
  await peerPdf.click();
  await expect(peerCanvas).toBeVisible();

  await page.getByRole("tab", { name: "main.tex", exact: true }).click();
  await editor.getByText(sentence, { exact: true }).click();
  await runCommand(page, /Show in PDF/);
  const highlight = page.getByLabel("Source location in PDF", { exact: true });
  await expect(highlight).toBeVisible();
  const box = await highlight.boundingBox();
  const bounds = await canvas.boundingBox();
  await canvas.click({
    modifiers: ["ControlOrMeta"],
    position: {
      x: box!.x - bounds!.x + box!.width / 2,
      y: box!.y - bounds!.y + box!.height / 2,
    },
  });
  await expect
    .poll(() => page.evaluate(() => getSelection()?.toString()))
    .toContain(sentence);
  expect(maps).toHaveLength(1);
});

test("a failed build keeps the last PDF, and the next good one replaces it", async ({
  page,
}) => {
  const pdfs: string[] = [];
  page.on("request", (request) => {
    const address = request.url();
    if (address.includes("/api/pdf/") && !pdfs.includes(address))
      pdfs.push(address);
  });
  const stored = async (pdf: string) => (await page.request.get(pdf)).status();

  const editor = await createProject(page, "Rebuilt", article(sentence));
  const source = page.getByRole("tab", { name: "main.tex", exact: true });
  await compile(page);
  await expect.poll(() => pdfs.length).toBe(1);

  await source.click();
  await editor.fill(article(String.raw`\input{missing}`));
  await page.getByRole("button", { name: "Compile", exact: true }).click();
  await expect(page.getByText(/missing\.tex/).first()).toBeVisible({
    timeout: 45_000,
  });
  expect(await stored(pdfs[0]!)).toBe(200);
  const log = page.getByRole("region", { name: "Bottom panel" });
  await expect(log).toContainText("! LaTeX Error: File `missing.tex'");

  await source.click();
  await editor.fill(article("A second version."));
  await compile(page);
  await expect(log).toContainText("Output written on");
  await expect.poll(() => pdfs.length).toBe(2);
  expect(await stored(pdfs[1]!)).toBe(200);
  expect(await stored(pdfs[0]!)).toBe(404);
});

test("compiling after inactivity uses the latest edit", async ({ page }) => {
  await page.goto("/settings/preferences", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Compile", exact: true }).click();
  await page.getByLabel("Compile after inactivity", { exact: true }).click();
  await saved(page, () =>
    page.getByRole("option", { name: "1 s", exact: true }).click(),
  );
  await createProject(
    page,
    "Idle",
    article("Built after the editor was idle."),
  );
  await expect(page.getByLabel("PDF page 1")).toBeVisible();
});

test("search, find and symbols work on the open project", async ({ page }) => {
  const editor = await createProject(page, "Searched", article(sentence));
  await openPanel(page, "Search");
  const search = page.getByRole("region", { name: "Search project files" });
  await search.getByLabel("Search query", { exact: true }).fill(sentence);
  const result = search
    .getByRole("list", { name: "Search results" })
    .getByRole("button", { name: `3: ${sentence}` });
  await expect(result.locator("mark")).toHaveText(sentence);
  await result.click();
  await expect(
    page.getByRole("tab", { name: "main.tex", exact: true, selected: true }),
  ).toBeVisible();

  await editor.click();
  await editor.press("ControlOrMeta+f");
  const file = page.getByRole("region", { name: "File main.tex" });
  await expect(
    file.getByRole("search", { name: "Find in file" }),
  ).toBeVisible();
  await file.getByRole("button", { name: "Close find" }).click();

  await editor.click();
  await openPanel(page, "Symbols");
  const symbols = page.getByRole("region", { name: "Symbols" });
  await symbols.getByLabel("Search symbols", { exact: true }).fill("alpha");
  await symbols
    .getByRole("button", { name: /\\alpha/ })
    .first()
    .click();
  await expect(editor).toContainText("\\alpha");
  await editor.press("ControlOrMeta+z");
  await expect(editor).not.toContainText("\\alpha");

  await editor.fill("repeated line\n".repeat(120));
  await openPanel(page, "Search");
  await search.getByLabel("Search query", { exact: true }).fill("repeated");
  await expect(
    search.getByText("Showing the first 100 of 120 lines."),
  ).toBeVisible();
});

test("LaTeX problems are reported and the document can be formatted", async ({
  page,
}) => {
  await createProject(page, "Formatted");
  const draft = await newFile(page, "draft.tex");
  await draft.fill("$10^10 + x_12$");
  await page.getByRole("button", { name: "Problems", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "Bottom panel" })
      .getByText(/write \^\{10\}/)
      .first(),
  ).toBeVisible();

  await draft.fill("\\begin{itemize}\n\\item Hello\n\\end{itemize}");
  await runCommand(page, /Format document/);
  await expect(draft.locator(".cm-line").nth(1)).toHaveText(
    /^ {2}\\item Hello$/,
  );
});

test("files and folders can be created, moved, uploaded and deleted", async ({
  page,
  context,
}) => {
  await createProject(page, "Files");
  const peer = await openTab(context, page);
  const peerFolder = fileTree(peer).getByRole("treeitem", {
    name: "notes",
    exact: true,
  });
  await treeMenu(page, "main.tex", "New folder…");
  const folderName = page.getByLabel("New folder name", { exact: true });
  await folderName.fill("notes");
  await folderName.press("Enter");
  await expect(peerFolder).toBeVisible();

  const draft = await newFile(page, "draft.tex");
  await draft.fill("This text follows the move.");
  await treeMenu(page, "draft.tex", "Rename…");
  const rename = page.getByLabel("Rename draft.tex", { exact: true });
  await rename.fill("chapter.tex");
  await rename.press("Enter");
  await treeMenu(page, "chapter.tex", "Cut");
  await treeMenu(page, "notes", "Paste");
  await expect(page.getByLabel("Source for notes/chapter.tex")).toContainText(
    "This text follows the move.",
  );
  const peerChapter = peerFolder.getByRole("treeitem", {
    name: "chapter.tex",
    exact: true,
  });
  await expect(peerChapter).toBeVisible();
  const download = page.waitForEvent("download");
  await treeMenu(page, "chapter.tex", "Download");
  expect((await download).suggestedFilename()).toBe("chapter.tex");
  expect(await readFile(await (await download).path(), "utf8")).toBe(
    "This text follows the move.",
  );

  const upload = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(new File(["% Uploaded bibliography"], "sources.bib"));
    return transfer;
  });
  await page
    .getByRole("region", { name: "Project files", exact: true })
    .dispatchEvent("drop", { dataTransfer: upload });
  await treeMenu(page, "sources.bib", "Open");
  await expect(page.getByLabel("Source for sources.bib")).toContainText(
    "% Uploaded bibliography",
  );

  const file = fileTree(page).getByRole("treeitem", {
    name: "sources.bib",
    exact: true,
  });
  const folder = fileTree(page).getByText("notes", { exact: true });
  const target = fileTree(page).locator("[data-drop-target]");
  await file.hover();
  await page.mouse.down();
  await folder.hover();
  await expect(target).toBeVisible();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(target).toHaveCount(0);
  await expect(page.getByLabel("Source for sources.bib")).toBeVisible();
  await file.dragTo(folder);
  for (const tab of [page, peer])
    await expect(
      fileTree(tab)
        .getByRole("treeitem", { name: "notes", exact: true })
        .getByRole("treeitem", { name: "sources.bib", exact: true }),
    ).toBeVisible();

  const files = page.getByRole("region", {
    name: "Project files",
    exact: true,
  });
  const { height } = (await files.boundingBox())!;
  await file.dragTo(files, { targetPosition: { x: 40, y: height - 20 } });
  await expect(
    peerFolder.getByRole("treeitem", { name: "sources.bib", exact: true }),
  ).toBeHidden();
  await expect(
    fileTree(peer).getByRole("treeitem", { name: "sources.bib", exact: true }),
  ).toBeVisible();

  await folder.click();
  await expect(
    fileTree(page).getByRole("treeitem", { name: "chapter.tex", exact: true }),
  ).toBeHidden();
  await treeMenu(page, "notes", "New file…");
  const nested = page.getByLabel("New file name", { exact: true });
  await nested.fill("nested.tex");
  await nested.press("Enter");
  await expect(page.getByLabel("Source for notes/nested.tex")).toBeVisible();
  await expect(
    fileTree(page).getByRole("treeitem", { name: "nested.tex", exact: true }),
  ).toBeVisible();

  await treeMenu(page, "chapter.tex", "Delete");
  await page
    .getByRole("alertdialog", { name: "Delete notes/chapter.tex?" })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await expect(peerChapter).toBeHidden();
});

test("panes split and close", async ({ page }) => {
  await createProject(page, "Split");
  await newFile(page, "draft.tex");
  const groups = page.locator('[data-slot="dock"] [data-slot="dock-group"]');
  const before = await groups.count();
  await groups
    .filter({ has: page.getByRole("tab", { name: "draft.tex", exact: true }) })
    .getByRole("button", { name: "Split pane", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Split right", exact: true })
    .click();
  await expect(groups).toHaveCount(before + 1);
  await page
    .getByRole("button", { name: "Close draft.tex", exact: true })
    .first()
    .click();
  await expect(page.getByLabel("Source for main.tex")).toBeVisible();
});

test("a panel or dialog that did not load can be tried again", async ({
  page,
}) => {
  const editor = await createProject(page, "Offline", article(sentence));
  const code = /\/assets\/(?:review-panel|share-dialog)-.*\.js$/;
  await page.route(code, (route) => route.abort());
  await openPanel(page, "Review");
  const failure = page.getByRole("alert").filter({ hasText: "did not load" });
  await expect(failure).toBeVisible();
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const failed = page.getByRole("dialog", { name: "This did not load" });
  await expect(failed).toBeVisible();
  await expect(editor).toContainText(sentence);

  await page.unroute(code);
  await failed.getByRole("button", { name: "Try again" }).click();
  const share = page.getByRole("dialog", { name: "Share this project" });
  await share.getByRole("button", { name: "Close", exact: true }).click();
  await failure.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByText("No review items", { exact: true }),
  ).toBeVisible();
});

test("the workspace is usable on a phone", async ({ page }) => {
  const editor = await createProject(
    page,
    "A long manuscript title for a narrow workspace that has to be shortened",
  );
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(
    page.getByRole("button", { name: "Compile", exact: true }),
  ).toBeInViewport({ ratio: 1 });
  const panels = page.getByRole("navigation", { name: "Workspace panels" });
  await panels.getByRole("button", { name: "Files", exact: true }).click();
  await expect(fileTree(page)).toBeVisible();
  await panels.getByRole("button", { name: "More panels" }).click();
  await page.getByRole("menuitem", { name: "Search", exact: true }).click();
  await expect(
    page.getByRole("searchbox", { name: "Search query" }),
  ).toBeVisible();
  await panels.getByRole("button", { name: "Editor", exact: true }).click();
  await expect(editor).toBeVisible();

  const status = page.getByRole("status").filter({ visible: true });
  await editor.fill(article(String.raw`\input{missing}`));
  await page.getByRole("button", { name: "Compile", exact: true }).click();
  await expect(status.getByText("Compiling…", { exact: true })).toBeVisible();
  await expect(status.getByText("LaTeX compilation failed")).toBeInViewport({
    timeout: 45_000,
  });
  await panels.getByRole("button", { name: "Editor", exact: true }).click();
  await editor.fill(article(sentence));
  await compile(page);
});

test("the header switches between projects and goes back to them", async ({
  page,
}) => {
  await createProject(page, "First paper");
  await createProject(page, "Second paper");
  const switcher = (name: string) =>
    page.getByRole("button", { name: `Switch project, ${name}` });
  await switcher("Second paper").click();
  await expect(page.getByRole("option")).toHaveText([
    /^Second paper/,
    "First paper",
  ]);
  await page.getByRole("combobox", { name: "Find a project" }).fill("first");
  await page.keyboard.press("Enter");
  await expect(switcher("First paper")).toBeVisible();
  await expect(page).toHaveTitle("First paper | Texfolia");

  await page.getByRole("link", { name: "Back to projects" }).click();
  await expect(
    page.getByRole("heading", { name: "Projects", exact: true }),
  ).toBeVisible();
});

test("Git commits and branches persist across requests", async ({ page }) => {
  const editor = await createProject(page, "Versioned", article(sentence));
  await newFile(page, "one.tex");
  await newFile(page, "two.tex");
  const navigation = page.getByRole("navigation", {
    name: "Project navigation",
  });
  await navigation.getByRole("button", { name: /^(Worktree|main)$/ }).click();
  const git = page.getByRole("region", { name: "Git repository" });
  await git.getByRole("tab", { name: "Remote", exact: true }).click();
  await expect(
    git.getByText("No repository is linked.", { exact: true }),
  ).toBeVisible();

  const changes = git.getByRole("tab", { name: /^Changes\b/ });
  const history = git.getByRole("tab", { name: /^History\b/ });
  await changes.click();
  const source = git.getByRole("listitem").filter({ hasText: "main.tex" });
  const stage = source.getByRole("button", { name: "Stage", exact: true });
  const unstage = source.getByRole("button", { name: "Unstage" });
  await stage.click();
  await unstage.click();
  await stage.click();
  await expect(unstage).toBeVisible();
  const message = "Persist a local commit";
  await git.getByPlaceholder("Describe your changes…").fill(message);
  await git.getByRole("button", { name: "Commit changes" }).click();
  await history.click();
  await expect(git.getByText(message, { exact: true })).toBeVisible();

  await changes.click();
  const gate = Promise.withResolvers<void>();
  await page.route("**/_serverFn/**", async (route) => {
    await gate.promise;
    await route.continue();
  });
  const stageAll = git.getByRole("button", { name: "Stage all" });
  await stageAll.click();
  await expect(stageAll).toHaveAttribute("aria-busy", "true");
  await expect(
    git.getByRole("button", { name: "Commit changes" }),
  ).not.toHaveAttribute("aria-busy");
  gate.resolve();
  await expect(git.getByRole("button", { name: "Unstage" })).toHaveCount(2);
  await expect(stageAll).toHaveCount(0);
  await git.getByPlaceholder("Describe your changes…").fill("Add the rest");
  await git.getByRole("button", { name: "Commit changes" }).click();
  await expect(git.getByText("Working tree clean.")).toBeVisible();

  await git
    .getByRole("textbox", { name: "New branch name" })
    .fill("review-edits");
  await git.getByRole("button", { name: "Create", exact: true }).click();
  const branch = (name: string) =>
    navigation.getByRole("button", { name, exact: true });
  await expect(branch("review-edits")).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await branch("review-edits").click();
  await history.click();
  await expect(git.getByText(message, { exact: true })).toBeVisible();
  await changes.click();
  await git.getByLabel("Switch branch").click();
  await page.getByRole("option", { name: "main", exact: true }).click();
  await git.getByRole("button", { name: "Checkout", exact: true }).click();
  await expect(branch("main")).toBeVisible();

  // The panel hears of an edit, without a click or a change of focus.
  await expect(source).toBeHidden();
  await page.getByRole("tab", { name: "main.tex", exact: true }).click();
  await editor.click();
  await page.keyboard.type("Edited. ");
  await expect(source).toContainText("modified");
});
