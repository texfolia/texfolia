/// <reference lib="dom" />

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { chromium, type Browser, type Page } from "playwright";

const origin = new URL(process.env.TEXFOLIA_E2E_URL ?? "http://localhost:3000");
const emailDir =
  process.env.TEXFOLIA_E2E_EMAIL_DIR ?? "apps/web/.wrangler/state/v3/email";

assert.ok(
  origin.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname),
  `The browser suite requires a local HTTP endpoint, got ${origin.origin}.`,
);

async function signIn(page: Page) {
  const redirectURL = new URL("/projects?view=trash", origin);
  const response = await fetch(redirectURL, { redirect: "manual" });
  assert.equal(response.status, 302);
  assert.equal(
    new URL(response.headers.get("location") ?? "", origin).searchParams.get(
      "redirectTo",
    ),
    "/projects?view=trash",
  );
  assert.equal(
    await (await fetch(new URL("/api/auth/get-session", origin))).json(),
    null,
  );

  const email = `e2e-${randomUUID()}@example.com`;
  await page.goto(new URL("/login?redirectTo=%2Fprojects", origin).href);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByRole("button", { name: "Send sign-in code" })
    .click({ timeout: 12000 });
  await page.getByLabel("Verification code").waitFor({ timeout: 15000 });
  let code: string | undefined;
  for (let attempt = 0; attempt < 30 && !code; attempt++) {
    const files = await readdir(emailDir).catch(() => [] as string[]);
    for (const file of files) {
      const content = await readFile(join(emailDir, file), "utf8").catch(
        () => "",
      );
      if (!content.includes(email)) continue;
      code = /\b\d{6}\b/.exec(content)?.[0];
      if (code) break;
    }
    if (!code) await Bun.sleep(250);
  }
  assert.ok(code, "Local email delivery wrote the sign-in code");
  await page.getByLabel("Verification code").fill(code);
  await page.getByRole("button", { name: "Verify code" }).click();
  await page.waitForURL(new URL("/projects", origin).href, { timeout: 15000 });
  await page.getByRole("heading", { name: "Projects" }).waitFor();
  console.log("Protected redirect and email sign-in passed.");
}

async function verifyWorkspace(page: Page, browser: Browser) {
  await page
    .getByLabel("Project name")
    .fill("Solid Worker smoke test", { timeout: 7000 });
  await page.getByRole("button", { name: "New project" }).click();
  await page.waitForURL(/\/project\/[0-9a-f-]+$/, { timeout: 15000 });
  await page
    .getByRole("heading", { name: "Solid Worker smoke test" })
    .waitFor();
  const editor = page.getByLabel("Source for main.tex");
  await editor.waitFor({ timeout: 15000 });

  const peer = await page.context().newPage();
  await peer.goto(page.url());
  const peerEditor = peer.getByLabel("Source for main.tex");
  await peerEditor.waitFor({ timeout: 15000 });

  await editor.fill(String.raw`\documentclass{article}
  \begin{document}
  Solid Worker says hello.
  \end{document}`);
  await peerEditor
    .getByText("Solid Worker says hello.", { exact: true })
    .waitFor({ timeout: 15000 });
  await page.getByRole("button", { name: "Compile" }).click();
  await page.getByLabel("PDF page 1").waitFor({ timeout: 60000 });
  await page
    .getByText("Compilation complete.", { exact: true })
    .waitFor({ timeout: 60000 });
  await page.waitForFunction(
    () =>
      (document.querySelector<HTMLCanvasElement>(
        'canvas[aria-label="PDF page 1"]',
      )?.width ?? 0) > 300,
  );
  try {
    await page.getByRole("button", { name: "Git", exact: true }).click();
    const git = page.getByRole("dialog", { name: "Git repository" });
    await git.getByText("No repository is linked.", { exact: true }).waitFor();
    await git
      .getByRole("button", { name: "Connect GitHub", exact: true })
      .waitFor();
    await git.getByRole("button", { name: "Close", exact: true }).click();
    await page
      .getByRole("button", { name: "Search project", exact: true })
      .click();
    const search = page.getByRole("dialog", { name: "Search project" });
    await search
      .getByLabel("Find in project", { exact: true })
      .fill("Solid Worker says hello.");
    await search
      .getByRole("button", { name: "Find matches", exact: true })
      .click();
    await search
      .getByRole("button", {
        name: "3 · Solid Worker says hello.",
        exact: true,
      })
      .click();
    await search.waitFor({ state: "hidden" });
    await verifyPdfNavigation(page, peer);
    const mainRegion = page.getByRole("region", { name: "File main.tex" });
    await mainRegion.getByRole("button", { name: "Find", exact: true }).click();
    await mainRegion.locator(".cm-search").waitFor();
    await mainRegion.locator('.cm-search button[name="close"]').click();
    await mainRegion
      .getByRole("button", { name: "Symbols", exact: true })
      .click();
    const symbols = page.getByRole("dialog", { name: "Insert LaTeX symbol" });
    await symbols.getByLabel("Search symbols", { exact: true }).fill("alpha");
    await symbols
      .getByRole("button", { name: /\\alpha/ })
      .first()
      .click();
    await symbols.waitFor({ state: "hidden" });
    await editor.getByText(/\\alpha/).waitFor();
    await editor.press("ControlOrMeta+z");
    await editor
      .getByText("Solid Worker says hello.", { exact: true })
      .waitFor();
    await verifyComments(page, peer);
    await verifyFiles(page, peer);
    await verifyDock(page, peer);
    await verifyGuestSharing(page, browser);
  } finally {
    await peer.close();
  }
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await page.waitForURL(new URL("/projects", origin).href);
  console.log(
    "Project creation, collaborative edits, compilation, and PDF preview passed.",
  );
}

async function verifyPdfNavigation(page: Page, peer: Page) {
  await peer.getByLabel("PDF page 1", { exact: true }).waitFor();
  await peer.reload();
  await peer.getByLabel("PDF page 1", { exact: true }).waitFor();

  const editor = page.getByLabel("Source for main.tex");
  const line = editor.getByText("Solid Worker says hello.", { exact: true });
  await line.click();
  await page.getByRole("button", { name: "Show in PDF", exact: true }).click();
  const highlight = page.getByLabel("Source location in PDF", { exact: true });
  try {
    await highlight.waitFor({ timeout: 8000 });
  } catch (cause) {
    throw new Error(await page.getByRole("status").first().innerText(), {
      cause,
    });
  }
  const box = await highlight.boundingBox();
  const canvas = page.getByLabel("PDF page 1", { exact: true });
  const bounds = await canvas.boundingBox();
  assert.ok(box && bounds);
  await canvas.click({
    modifiers: ["ControlOrMeta"],
    position: {
      x: box.x - bounds.x + box.width / 2,
      y: box.y - bounds.y + box.height / 2,
    },
  });
  await page.waitForFunction(() =>
    getSelection()?.toString().includes("Solid Worker says hello."),
  );
  console.log(
    "Shared PDF reload and SyncTeX navigation in both directions passed.",
  );
}

async function verifyComments(page: Page, peer: Page) {
  await peer.getByRole("button", { name: "Comments", exact: true }).click();
  const remote = peer.getByRole("dialog", { name: "Comments" });
  await remote.getByText("No comments yet.", { exact: true }).waitFor();
  await page.getByLabel("Source for main.tex").press("ControlOrMeta+a");
  await page.getByRole("button", { name: "Comment on selection" }).click();
  const local = page.getByRole("dialog", { name: "Comments" });
  await local
    .getByLabel("New comment", { exact: true })
    .fill("Consider revising this passage.");
  await local.getByRole("button", { name: "Post comment" }).click();
  await remote
    .getByText("Consider revising this passage.", { exact: true })
    .waitFor();
  await local.getByLabel("Reply", { exact: true }).fill("I will update it.");
  await local.getByRole("button", { name: "Post reply" }).click();
  await remote.getByText("I will update it.", { exact: true }).waitFor();
  await local.getByRole("button", { name: "Resolve thread" }).click();
  await remote.getByText("Resolved", { exact: true }).waitFor();
  await remote.getByRole("button", { name: "main.tex", exact: true }).click();
  await remote.waitFor({ state: "hidden" });
  await peer.locator(".cm-selectionBackground").first().waitFor();
  await local.getByRole("button", { name: "Reopen thread" }).click();
  await local.getByRole("button", { name: "Resolve thread" }).waitFor();
  await local.getByRole("button", { name: "Delete thread" }).click();
  await local.getByRole("button", { name: "Confirm deletion" }).click();
  await local.getByText("No comments yet.", { exact: true }).waitFor();
  await local.getByRole("button", { name: "Close", exact: true }).click();
  console.log(
    "Anchored comments, replies, resolution, navigation and deletion passed across two tabs.",
  );
}

async function verifyFiles(page: Page, peer: Page) {
  await page.getByRole("button", { name: "New folder", exact: true }).click();
  const folder = page.getByRole("dialog", { name: "New folder" });
  await folder.getByLabel("Name", { exact: true }).fill("notes");
  await folder.getByRole("button", { name: "Create folder" }).click();
  await folder.waitFor({ state: "hidden" });
  await peer.getByText("notes/", { exact: true }).waitFor();
  await page.getByRole("button", { name: "New file", exact: true }).click();
  const file = page.getByRole("dialog", { name: "New file" });
  await file.getByLabel("Name", { exact: true }).fill("draft.tex");
  await file.getByRole("button", { name: "Create file" }).click();
  const draft = page.getByLabel("Source for draft.tex");
  const draftPanel = page.getByRole("region", { name: "File draft.tex" });
  await draft.fill("$10^10 + x_12$");
  await draftPanel
    .getByRole("button", { name: "Problems", exact: true })
    .click();
  await draftPanel
    .locator(".cm-panel-lint")
    .getByText(/brace/i)
    .first()
    .waitFor();
  await draft.fill(String.raw`\begin{itemize}
\item Hello
\end{itemize}`);
  await draftPanel
    .getByRole("button", { name: "Format document", exact: true })
    .click();
  await page.waitForFunction(() =>
    [
      ...document.querySelectorAll(
        '[aria-label="Source for draft.tex"] .cm-line',
      ),
    ].some((line) => line.textContent === "  \\item Hello"),
  );
  await draft.fill("This project file follows the move.");
  await peer.getByRole("button", { name: "draft.tex", exact: true }).waitFor();
  await page.getByRole("button", { name: "Move or rename draft.tex" }).click();
  const rename = page.getByRole("dialog", { name: "Move or rename" });
  await rename.getByLabel("Name", { exact: true }).fill("chapter.tex");
  await rename.getByRole("combobox", { name: "Destination folder" }).click();
  await page.getByRole("option", { name: "notes", exact: true }).click();
  await rename.getByRole("button", { name: "Save" }).click();
  await page
    .getByRole("button", { name: "Close notes/chapter.tex", exact: true })
    .waitFor();
  await page
    .getByLabel("Source for notes/chapter.tex")
    .getByText("This project file follows the move.", { exact: true })
    .waitFor();
  await peer
    .getByRole("button", { name: "notes/chapter.tex", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  const upload = page.getByRole("dialog", { name: "Upload files" });
  await upload.getByLabel("Files", { exact: true }).setInputFiles({
    name: "sources.bib",
    mimeType: "text/plain",
    buffer: Buffer.from("% Uploaded bibliography"),
  });
  await upload.getByRole("button", { name: "Upload files" }).click();
  await page.getByRole("button", { name: "sources.bib", exact: true }).click();
  await page
    .getByLabel("Source for sources.bib")
    .getByText("% Uploaded bibliography", { exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Delete notes/chapter.tex", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Delete from project" })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await peer
    .getByRole("button", { name: "notes/chapter.tex", exact: true })
    .waitFor({ state: "hidden" });
  console.log(
    "File and folder creation, rename and move, upload, and deletion passed across two tabs.",
  );
}

async function verifyDock(page: Page, peer: Page) {
  await page.getByRole("button", { name: "Scratchpad", exact: true }).click();
  await page
    .getByRole("button", { name: "Close Scratchpad", exact: true })
    .waitFor();
  await page.getByLabel("Source for Scratchpad").waitFor();
  const content = page
    .locator('[data-slot="dock"] [data-slot="dock-group"]')
    .first();
  const bounds = await content.boundingBox();
  assert.ok(bounds);
  await page
    .getByRole("tab", { name: "Scratchpad", exact: true })
    .dragTo(content, {
      sourcePosition: { x: 10, y: 10 },
      targetPosition: { x: 8, y: bounds.height / 2 },
    });
  const split = () =>
    document.querySelectorAll('[data-slot="dock"] [data-slot="dock-group"]')
      .length === 2;
  await page.waitForFunction(split, undefined, { timeout: 7000 });
  await page.reload();
  await page.waitForFunction(split, undefined, { timeout: 7000 });
  await page
    .getByRole("button", { name: "Close Scratchpad", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Close main.tex", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "main.tex", exact: true }).click();
  await page
    .getByLabel("Source for main.tex")
    .getByText("Solid Worker says hello.", { exact: true })
    .waitFor();
  console.log("Dock preserved the dragged Scratchpad split after a reload.");
  const main = page.getByRole("region", { name: "File main.tex" });
  await main.getByRole("button", { name: "Visual mode", exact: true }).click();
  const visual = page.getByRole("textbox", {
    name: "Visual editor for main.tex",
  });
  const paragraph = visual.getByText("Solid Worker says hello.", {
    exact: true,
  });
  await paragraph.click();
  await paragraph.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  });
  await page.keyboard.insertText(" Edited in visual mode.");
  await peer
    .getByLabel("Source for main.tex")
    .getByText("Solid Worker says hello. Edited in visual mode.", {
      exact: true,
    })
    .waitFor();
  await main.getByRole("button", { name: "Source mode", exact: true }).click();
  await page
    .getByLabel("Source for main.tex")
    .getByText("Solid Worker says hello. Edited in visual mode.", {
      exact: true,
    })
    .waitFor();
  console.log(
    "Tiptap visual edits synchronized to a second source editor and survived switching modes.",
  );
}

async function verifyGuestSharing(page: Page, browser: Browser) {
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share this project" });
  await dialog.getByRole("button", { name: "Create view link" }).click();
  const output = dialog.getByLabel("New share link");
  await output.waitFor();
  const url = await output.innerText();
  const guest = await browser.newContext();
  try {
    const guestPage = await guest.newPage();
    await guestPage.goto(url);
    await guestPage.getByText("View-only access").waitFor();
    assert.equal(
      new URL(guestPage.url()).pathname,
      new URL(page.url()).pathname,
    );
    await guestPage
      .getByLabel("File preview")
      .getByText(/Solid Worker says hello/)
      .waitFor();
    await dialog.getByRole("button", { name: "Revoke", exact: true }).click();
    await output.waitFor({ state: "detached" });
    await guestPage.goto(url);
    await guestPage
      .getByRole("heading", { name: "This link no longer works" })
      .waitFor();
    console.log(
      "An anonymous guest opened a shared source and lost access after revocation.",
    );
  } finally {
    await guest.close();
  }
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
}

async function verifyImportAndTags(page: Page) {
  await page.goto(new URL("/projects", origin).href);
  await page.getByRole("button", { name: "Import files", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import project files" });
  await dialog.locator('input[aria-label="Project files"]').setInputFiles({
    name: "imported.tex",
    mimeType: "text/plain",
    buffer: Buffer.from("% Imported project contents"),
  });
  await dialog.getByLabel("Project name").fill("Imported Solid project");
  await dialog
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await page.getByRole("heading", { name: "Imported Solid project" }).waitFor();
  await page
    .getByLabel("Source for imported.tex")
    .getByText("% Imported project contents", { exact: true })
    .waitFor();
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  const project = page
    .getByRole("listitem")
    .filter({ hasText: "Imported Solid project" });
  await project.getByRole("button", { name: "Edit tags", exact: true }).click();
  await page
    .getByLabel("Tags, separated by commas")
    .fill("Research, latex, research");
  await page.getByRole("button", { name: "Save tags", exact: true }).click();
  await project
    .getByRole("list", { name: "Project tags" })
    .getByText("research", { exact: true })
    .waitFor();
  await page.reload();
  const tags = await project
    .getByRole("list", { name: "Project tags" })
    .getByRole("listitem")
    .allTextContents();
  assert.deepEqual(tags, ["latex", "research"]);
  console.log(
    "Project import opened the uploaded file and private tags persisted after reload.",
  );
}

async function verifyStarter(page: Page) {
  await page.goto(new URL("/templates/article", origin).href);
  await page.getByRole("heading", { name: "Article" }).waitFor();
  await page.getByRole("link", { name: "Use this template" }).click();
  await page.waitForURL(new URL("/projects?template=article", origin).href);
  const name = page.getByLabel("Project name");
  await name.fill("Article from Solid templates");
  await page.getByRole("button", { name: "Use Article" }).click();
  await page.waitForURL(/\/project\/[0-9a-f-]+$/, { timeout: 15000 });
  await page
    .getByLabel("Source for main.tex")
    .getByText(/documentclass/)
    .first()
    .waitFor();
  await page.goto(new URL("/projects", origin).href);
  console.log(
    "Template selection, project creation, and loading the starter source passed.",
  );
}

async function verifyProjectActions(page: Page) {
  const card = page
    .getByRole("listitem")
    .filter({ hasText: "Solid Worker smoke test" });
  await card.getByRole("button", { name: "Rename" }).click();
  await page.getByLabel("New project name").fill("Renamed Solid project");
  await page.getByRole("button", { name: "Save name" }).click();
  const renamed = page
    .getByRole("listitem")
    .filter({ hasText: "Renamed Solid project" });
  await renamed.getByRole("button", { name: "Move to trash" }).click();
  await page.getByRole("link", { name: "Trash", exact: true }).click();
  await page
    .getByRole("listitem")
    .filter({ hasText: "Renamed Solid project" })
    .getByRole("button", { name: "Restore" })
    .click();
  await page.getByRole("link", { name: "Active projects" }).click();
  await page.getByRole("link", { name: "Renamed Solid project" }).waitFor();
  console.log("Project rename, trash, and restore passed.");
}

async function verifySettings(page: Page) {
  await page.goto(new URL("/settings/preferences", origin).href);
  const size = page.getByLabel("Source editor font size");
  await size.fill("17");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await page.getByText("Preferences saved.").waitFor();
  await page.reload();
  await size.waitFor();
  assert.equal(await size.inputValue(), "17");
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await page.getByLabel("Display name").fill("Solid settings smoke");
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByText("Profile saved.").waitFor();
  await page.reload();
  await page.getByLabel("Display name").waitFor();
  assert.equal(
    await page.getByLabel("Display name").inputValue(),
    "Solid settings smoke",
  );
  await page.getByRole("link", { name: "Compile keys", exact: true }).click();
  await page.getByLabel("Key name", { exact: true }).fill("Browser workflow");
  await page.getByRole("button", { name: "Create key", exact: true }).click();
  const secret = page.getByLabel(
    "Copy this key now. Texfolia shows it only once.",
  );
  await secret.waitFor();
  assert.ok(
    (await secret.inputValue()).startsWith("tf_compile_"),
    "A compile key is shown once.",
  );
  await page.reload();
  await page
    .getByRole("button", { name: "Revoke Browser workflow", exact: true })
    .click();
  assert.equal(await secret.count(), 0);
  await page
    .getByRole("alertdialog", { name: "Revoke Browser workflow?" })
    .getByRole("button", { name: "Revoke key", exact: true })
    .click();
  await page.getByText("Compile key revoked.", { exact: true }).waitFor();
  await page.getByText("No compile keys.", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Connections", exact: true }).click();
  await page
    .getByRole("button", { name: "Connect GitHub", exact: true })
    .waitFor();
  await page.getByText("No apps connected.", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Usage", exact: true }).click();
  await page.getByRole("heading", { name: "Usage", exact: true }).waitFor();
  const cap = page.getByLabel("Monthly cap (USD)", { exact: true });
  await cap.fill("15.25");
  await page.getByRole("button", { name: "Save cap", exact: true }).click();
  await page.getByText("Usage settings saved.", { exact: true }).waitFor();
  await page.reload();
  assert.equal(await cap.inputValue(), "15.25");
  await page.getByRole("link", { name: "AI runs", exact: true }).click();
  await page.getByText("No AI runs in this period.", { exact: true }).waitFor();
  await verifyOrganization(page);
  await page.goto(new URL("/projects", origin).href);
  console.log(
    "Editor preferences, account profile, and compile key lifecycle passed.",
  );
}

async function verifyOrganization(page: Page) {
  await page.getByRole("link", { name: "Organizations", exact: true }).click();
  await page
    .getByRole("link", { name: "New organization", exact: true })
    .click();
  await page
    .getByLabel("Organization name", { exact: true })
    .fill("Browser organization");
  await page
    .getByRole("button", { name: "Create organization", exact: true })
    .click();
  await page.waitForURL(/\/settings\/billing\?organizationId=/);
  await page
    .getByRole("heading", { name: "Browser organization", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Choose Team", exact: true })
    .waitFor();
  await page
    .getByRole("link", { name: "Compare plans", exact: true })
    .waitFor();
  await page.getByRole("link", { name: "Organizations", exact: true }).click();
  await page
    .getByRole("heading", { name: "Browser organization", exact: true })
    .waitFor();
  await page.getByLabel("Team name", { exact: true }).fill("Proofreading");
  await page.getByRole("button", { name: "Create team", exact: true }).click();
  await page
    .getByRole("heading", { name: "Proofreading", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Load events", exact: true }).click();
  try {
    await page
      .getByRole("table", { name: "Events", exact: true })
      .getByText("team.created", { exact: true })
      .waitFor({ timeout: 8000 });
  } catch (cause) {
    throw new Error((await page.getByRole("main").innerText()).slice(-1400), {
      cause,
    });
  }
  console.log("Organization creation, team management, and audit log passed.");
}

const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await signIn(page);
  await verifyWorkspace(page, browser);
  await verifyProjectActions(page);
  await verifyImportAndTags(page);
  await verifyStarter(page);
  await verifySettings(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.waitForURL(new URL("/login", origin).href, { timeout: 15000 });
  assert.deepEqual(errors, []);
  console.log("Browser workflows and sign-out passed.");
} finally {
  await browser.close();
}
