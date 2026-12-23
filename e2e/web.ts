/// <reference lib="dom" />

import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { type Browser, chromium, type Page } from "playwright";

import { promptCharge, serveWorkersAi, slowChunks } from "./workers-ai.ts";

const origin = new URL(process.env.TEXFOLIA_E2E_URL ?? "http://localhost:3000");
// Miniflare writes each sent email's text part under
// miniflare-<id>/email-text/. The body doesn't name the recipient, so the
// suite reads the newest one sent after it asked for a code.
const emailDir =
  process.env.TEXFOLIA_E2E_EMAIL_DIR ??
  "apps/web/.cloudflare/.wrangler/tmp/email";

async function newestEmailSince(since: number) {
  const files = await readdir(emailDir, { recursive: true }).catch(
    () => [] as string[],
  );
  let newest: { path: string; time: number } | undefined;
  for (const file of files) {
    if (!file.includes("email-text") || !file.endsWith(".txt")) continue;
    const path = join(emailDir, file);
    const time = (await stat(path).catch(() => undefined))?.mtimeMs ?? 0;
    if (time >= since && (!newest || time > newest.time))
      newest = { path, time };
  }
  return newest && readFile(newest.path, "utf8");
}

assert.ok(
  origin.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname),
  `The browser suite requires a local HTTP endpoint, got ${origin.origin}.`,
);

function hasControlButtonShape(button: Element) {
  const style = getComputedStyle(button);
  const radius = Number.parseFloat(style.borderRadius);
  return (
    style.backgroundColor !== "rgba(0, 0, 0, 0)" &&
    radius > 0 &&
    radius < button.getBoundingClientRect().height / 2
  );
}

async function verifySiteNavigation(page: Page) {
  await page.goto(origin.href, { waitUntil: "networkidle" });
  const demo = page.getByRole("group", {
    name: "Shared research workspace",
  });
  await demo
    .getByRole("img", { name: "Damped oscillation with dashed decay bounds" })
    .waitFor();
  await demo.getByText("Alex Park", { exact: true }).waitFor();
  await demo.getByText("Texfolia Agent", { exact: true }).waitFor();
  await demo.getByText("Accepted", { exact: true }).waitFor();
  assert.equal(await demo.getByRole("button").count(), 0);
  const banner = page.getByRole("banner");
  const logIn = banner.getByRole("button", { name: "Log in" });
  assert.ok(await logIn.evaluate(hasControlButtonShape));
  assert.equal(
    await banner.getByRole("button", { name: "Start writing" }).count(),
    0,
  );
  const nav = page.getByRole("navigation", { name: "Main" });
  const product = nav.getByRole("button", { name: "Product" });
  const useCases = nav.getByRole("button", { name: "Solutions" });
  const resources = nav.getByRole("button", { name: "Resources" });
  const pricing = nav.getByRole("link", { name: "Pricing" });
  await product.press("ArrowRight");
  assert.ok(await useCases.evaluate((button) => button.matches(":focus")));
  await useCases.press("ArrowDown");
  const research = nav.getByRole("link", { name: /^Research/ });
  await research.waitFor();
  assert.ok(await research.evaluate((link) => link.matches(":focus")));
  await page.keyboard.press("Escape");
  await research.waitFor({ state: "hidden" });
  assert.ok(await useCases.evaluate((button) => button.matches(":focus")));
  await useCases.press("ArrowRight");
  assert.ok(await resources.evaluate((button) => button.matches(":focus")));
  assert.equal(
    await nav.getByRole("button", { name: "Developers" }).count(),
    0,
  );
  const docs = nav.getByRole("link", { name: /^Docs/ });
  assert.equal(await docs.count(), 0);
  await resources.press("ArrowDown");
  await docs.waitFor();
  assert.equal(await docs.getAttribute("href"), "https://docs.texfolia.com/");
  assert.ok(await docs.evaluate((link) => link.matches(":focus")));
  await page.keyboard.press("Escape");
  await docs.waitFor({ state: "hidden" });
  assert.ok(await resources.evaluate((button) => button.matches(":focus")));
  await resources.press("ArrowRight");
  assert.ok(await pricing.evaluate((link) => link.matches(":focus")));
  await pricing.press("ArrowLeft");
  await resources.press("ArrowLeft");
  await useCases.press("ArrowLeft");
  assert.ok(await product.evaluate((button) => button.matches(":focus")));
  await product.press("ArrowDown");
  const editor = nav.getByRole("link", { name: /^Editor\b/ });
  await editor.waitFor();
  assert.ok(await editor.evaluate((link) => link.matches(":focus")));
  await page.keyboard.press("Escape");
  await editor.waitFor({ state: "hidden" });
  assert.ok(await product.evaluate((button) => button.matches(":focus")));
  await pricing.click();
  await page.waitForURL(new URL("/pricing", origin).href);
  assert.equal(await pricing.getAttribute("aria-current"), "page");

  const desktop = page.viewportSize();
  assert.ok(desktop);
  await page.setViewportSize({ width: 360, height: 760 });
  const menu = page.getByRole("button", { name: "Navigation menu" });
  await menu.click();
  const mobileNav = page.getByRole("navigation", { name: "Mobile" });
  await mobileNav.getByText("Solutions", { exact: true }).waitFor();
  for (const [name, href] of [
    ["Research", "/#agent"],
    ["Students", "/pricing"],
    ["Labs & teams", "/#collaboration"],
    ["Reports", "/#collaboration"],
    ["Presentations", "/#workspace"],
    ["Books & theses", "/#compiler"],
  ] as const) {
    assert.equal(
      await mobileNav
        .getByRole("link", { name, exact: true })
        .getAttribute("href"),
      href,
    );
  }
  await mobileNav.getByText("Resources", { exact: true }).waitFor();
  assert.equal(
    await mobileNav.getByText("Developers", { exact: true }).count(),
    0,
  );
  await mobileNav.getByRole("link", { name: "Pricing" }).waitFor();
  assert.equal(
    await mobileNav.getByRole("link", { name: "Docs" }).getAttribute("href"),
    "https://docs.texfolia.com/",
  );
  await mobileNav.getByRole("link", { name: "Reports" }).click();
  await page.waitForURL(new URL("/#collaboration", origin).href);
  await page.getByRole("banner").waitFor();
  await menu.click();
  await mobileNav.getByRole("link", { name: "Editor", exact: true }).click();
  await page.waitForURL(new URL("/#workspace", origin).href);
  await mobileNav.waitFor({ state: "hidden" });
  await page.setViewportSize(desktop);
  await logIn.click();
  await page.waitForURL(new URL("/login", origin).href);
  console.log("Desktop and mobile site navigation passed.");
}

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
  await page.goto(new URL("/login?redirectTo=%2Fprojects", origin).href, {
    waitUntil: "networkidle",
  });
  const field = page.getByLabel("Email", { exact: true });
  assert.equal(await field.getAttribute("placeholder"), "you@example.com");
  await page.getByRole("button", { name: "GitHub", exact: true }).focus();
  for (const provider of ["GitLab", "Google", "Microsoft"]) {
    await page.keyboard.press("Tab");
    assert.ok(
      await page
        .getByRole("button", { name: provider, exact: true })
        .evaluate((button) => button.matches(":focus")),
    );
  }
  await page.keyboard.press("Tab");
  assert.ok(await field.evaluate((input) => input.matches(":focus")));
  await field.fill(email);
  assert.ok(
    await field.evaluate(async (input) => {
      await Promise.all(
        input.getAnimations().map((animation) => animation.finished),
      );
      const style = getComputedStyle(input);
      return (
        style.outlineStyle === "none" &&
        style.boxShadow.includes("0px 0px 0px 3px")
      );
    }),
    "The email field has a 3px focus ring without an offset outline",
  );
  const requestedAt = Date.now() - 1000;
  await page
    .getByRole("button", { name: "Continue with email" })
    .click({ timeout: 12000 });
  await page.getByLabel("Verification code").waitFor({ timeout: 15000 });
  let code: string | undefined;
  for (let attempt = 0; attempt < 30 && !code; attempt++) {
    const content = await newestEmailSince(requestedAt);
    code = content && /\b\d{6}\b/.exec(content)?.[0];
    if (!code) await Bun.sleep(250);
  }
  assert.ok(code, "Local email delivery wrote the sign-in code");
  await page.getByLabel("Verification code").fill(code);
  await page.waitForURL(new URL("/projects", origin).href, { timeout: 15000 });
  await page.getByRole("heading", { name: "Projects", exact: true }).waitFor();
  console.log("Protected redirect and email sign-in passed.");
  return email;
}

async function saveSettings(page: Page, action: () => Promise<void>) {
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.startsWith("/_app/remote/") &&
      response.request().method() === "POST",
  );
  await action();
  assert.ok((await saved).ok());
}

async function chooseAppTheme(page: Page) {
  await page.goto(new URL("/settings/appearance", origin).href);
  const desktop = page.viewportSize();
  assert.ok(desktop);
  await page.setViewportSize({ width: 320, height: 740 });
  const schemes = page.getByRole("radiogroup", { name: "Color scheme" });
  const darkScheme = schemes.getByRole("radio", { name: "Dark", exact: true });
  await darkScheme.waitFor();
  const choices = await schemes
    .getByRole("radio")
    .evaluateAll((radios) =>
      radios.map((radio) => radio.getBoundingClientRect().toJSON()),
    );
  assert.equal(choices.length, 3);
  assert.ok(
    choices.every(
      (choice, i) =>
        choice.top === choices[0].top &&
        choice.right <= 320 &&
        (i === 0 || choice.left > choices[i - 1].right),
    ),
    "Color schemes fit in one row without overlapping",
  );
  await page.setViewportSize(desktop);
  await saveSettings(page, () => darkScheme.click());
  const darkTheme = page.getByRole("combobox", {
    name: "Dark theme",
    exact: true,
  });
  async function chooseDarkTheme(name: string) {
    await darkTheme.click();
    await page.getByLabel("Search dark themes", { exact: true }).fill(name);
    const option = page.getByRole("option", { name, exact: true });
    await saveSettings(page, () => option.click());
  }
  await chooseDarkTheme("Catppuccin Mocha");
  await page.reload();
  assert.equal((await darkTheme.textContent())?.trim(), "Catppuccin Mocha");
  await darkTheme.click();
  await page.getByRole("option", { name: "Dracula", exact: true }).hover();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "dracula/dark",
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "catppuccin/mocha",
  );
  await chooseDarkTheme("Midnight");
  await page.reload();
  assert.equal((await darkTheme.textContent())?.trim(), "Midnight");
  await page
    .getByRole("navigation", { name: "Projects", exact: true })
    .getByRole("link", { name: "All projects", exact: true })
    .click();
  await page.getByRole("heading", { name: "Projects", exact: true }).waitFor();
  assert.equal(
    await page.evaluate(() => document.documentElement.dataset.theme),
    "midnight/dark",
  );
}

async function verifyThemeBoundary(page: Page) {
  const projects = page
    .getByRole("banner")
    .getByRole("button", { name: "Projects" });
  const create = page.getByRole("button", { name: "New project" });
  const checkMarketing = async () => {
    await projects.waitFor();
    assert.equal(await page.locator("html").getAttribute("data-theme"), null);
    assert.notEqual(
      await page.evaluate(
        () => getComputedStyle(document.body).backgroundColor,
      ),
      "rgb(16, 21, 35)",
    );
  };
  await page.goto(new URL("/pricing", origin).href, {
    waitUntil: "networkidle",
  });
  await checkMarketing();
  await projects.click();
  await create.waitFor();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "midnight/dark",
  );
  await page.goBack();
  await checkMarketing();
  await page.goForward();
  await create.waitFor();
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "midnight/dark",
  );
  console.log(
    "Marketing and app themes stay separate across browser navigation.",
  );
}

async function verifyEditorTheme(page: Page) {
  await page.waitForFunction(
    () =>
      document.querySelector(".cm-editor") &&
      getComputedStyle(document.querySelector(".cm-editor")!)
        .backgroundColor === "rgb(16, 21, 35)",
  );
  await page
    .getByRole("toolbar", { name: "Project actions" })
    .getByRole("button", { name: "Settings", exact: true })
    .click();
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await settings.getByRole("tab", { name: "Appearance", exact: true }).click();
  await settings
    .getByRole("radiogroup", { name: "Color scheme", exact: true })
    .waitFor();
  await settings.getByLabel("Dark theme", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "hidden" });
  console.log("Theme persistence and editor settings passed.");
}

const projectName =
  "Solid Worker smoke test with a long manuscript title for a narrow workspace";

async function verifyLiveReview(page: Page, browser: Browser) {
  const context = await browser.newContext();
  try {
    const peer = await context.newPage();
    const email = await signIn(peer);
    await page.getByRole("button", { name: "Share", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Share this project" });
    await dialog.getByLabel("Collaborator email").fill(email);
    await dialog.getByLabel("Collaborator role").click();
    await page.getByRole("option", { name: "Reviewer", exact: true }).click();
    await dialog.getByRole("button", { name: "Invite", exact: true }).click();
    await dialog.getByText(email, { exact: true }).waitFor();
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    await peer.goto(page.url(), { waitUntil: "networkidle" });
    await observeLiveReview(page, peer);
  } finally {
    await context.close();
  }
}

async function observeLiveReview(page: Page, peer: Page) {
  await peer
    .getByRole("toolbar", { name: "Workspace panels", exact: true })
    .getByRole("button", { name: "Review", exact: true })
    .click();
  await peer.getByText("No review items", { exact: true }).waitFor();

  await page.getByRole("tab", { name: "main.tex", exact: true }).click();
  const editor = page.getByLabel("Source for main.tex");
  await editor.getByText("Solid Worker says hello.", { exact: true }).click();
  await page.getByRole("button", { name: "Command palette" }).click();
  await page.getByRole("option", { name: /Add review comment/ }).click();
  const note = "Check this sentence before submitting.";
  await page.getByPlaceholder("Write a comment…").fill(note);
  await page.getByRole("button", { name: "Post", exact: true }).click();
  await peer.getByText(note, { exact: true }).waitFor();

  const reply = "I checked the wording.";
  await page.getByLabel("Reply to thread").fill(reply);
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await peer.getByText(reply, { exact: false }).waitFor();

  await page.getByRole("button", { name: "Resolve", exact: true }).click();
  await peer.getByText(note, { exact: true }).waitFor({ state: "hidden" });
  await page.getByText("Closed", { exact: true }).click();
  await page.getByRole("button", { name: "Reopen", exact: true }).click();
  await peer.getByText(note, { exact: true }).waitFor();
  await page.getByRole("button", { name: "Close Review", exact: true }).click();
  await peer.getByRole("button", { name: "Close Review", exact: true }).click();
  console.log(
    "A second open workspace saw comments, replies, resolution, and reopening.",
  );
}

async function verifyWorkspace(page: Page, browser: Browser) {
  await page.getByRole("button", { name: "New project" }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByLabel("Project name").fill(projectName, { timeout: 7000 });
  await dialog.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL(/\/project\/[0-9a-f-]+$/, { timeout: 15000 });
  await page.getByRole("heading", { name: projectName }).waitFor();
  const editor = page.getByLabel("Source for main.tex");
  await editor.waitFor({ timeout: 15000 });

  const breadcrumb = page.getByRole("navigation", {
    name: "Project navigation",
  });
  const desktop = page.viewportSize();
  assert.ok(desktop);
  await page.setViewportSize({ width: 375, height: 812 });
  const compile = page.getByRole("button", { name: "Compile", exact: true });
  const bounds = await compile.boundingBox();
  assert.ok(
    bounds && bounds.x + bounds.width <= 375,
    "Compile fits beside the project title",
  );
  const mobilePanels = page.getByRole("navigation", {
    name: "Workspace panels",
  });
  await mobilePanels
    .getByRole("button", { name: "Files", exact: true })
    .click();
  await page.getByRole("tree", { name: "Project files" }).waitFor();
  await mobilePanels.getByRole("button", { name: "More panels" }).click();
  await page.getByRole("menuitem", { name: "Search", exact: true }).click();
  await page.getByRole("searchbox", { name: "Search query" }).waitFor();
  await mobilePanels
    .getByRole("button", { name: "Editor", exact: true })
    .click();
  await editor.waitFor();
  await page.setViewportSize(desktop);
  await verifyEditorTheme(page);
  const peer = await page.context().newPage();
  const initialSync = Promise.withResolvers<void>();
  await peer.routeWebSocket(
    /\/api\/collaboration\/[^/]+\/[0-9a-f-]+(?:\?|$)/i,
    (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        void initialSync.promise.then(() => socket.send(message));
      });
    },
  );
  let projectChanges = 0;
  await peer.routeWebSocket(
    /\/api\/collaboration\/[^/]+\/reviews(?:\?|$)/,
    (socket) => {
      const server = socket.connectToServer();
      server.onMessage((message) => {
        if (message === "project-changed") projectChanges++;
        socket.send(message);
      });
    },
  );
  await peer.goto(page.url());
  const peerEditor = peer.getByLabel("Source for main.tex");
  try {
    await peer.getByText("Connecting to the collaborative editor…").waitFor();
    await new Promise((resolve) => setTimeout(resolve, 750));
    assert.equal(
      await peerEditor.count(),
      0,
      "An unsynced snapshot stays read-only",
    );
  } finally {
    initialSync.resolve();
  }
  await peerEditor.waitFor({ timeout: 15000 });
  const initialSource = await editor.innerText();
  assert.equal(
    await peerEditor.innerText(),
    initialSource,
    "Sync seeds the source exactly once",
  );

  await editor.fill(String.raw`\documentclass{article}
  \begin{document}
  Solid Worker says hello.
  \end{document}`);
  await peerEditor
    .getByText("Solid Worker says hello.", { exact: true })
    .waitFor({ timeout: 15000 });
  const changesBeforeCompile = projectChanges;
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
    await breadcrumb.getByRole("button", { name: "Worktree" }).click();
    const git = page.getByRole("region", { name: "Git repository" });
    await git.getByRole("tab", { name: "Remote", exact: true }).click();
    await git.getByText("No repository is linked.", { exact: true }).waitFor();
    await git.getByText("Connect a Git provider", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Close Git", exact: true }).click();
    await page
      .getByRole("toolbar", { name: "Workspace panels", exact: true })
      .getByRole("button", { name: "Search", exact: true })
      .click();
    const search = page.getByRole("region", { name: "Search project files" });
    await search
      .getByLabel("Search query", { exact: true })
      .fill("Solid Worker says hello.");
    await search.getByRole("button", { name: "Search", exact: true }).click();
    await search
      .getByRole("list", { name: "Search results" })
      .getByRole("button", { name: "3: Solid Worker says hello." })
      .click();
    await page
      .getByRole("tab", { name: "main.tex", exact: true, selected: true })
      .waitFor();
    await page.getByRole("tab", { name: "Search", exact: true }).click();
    await page
      .getByRole("button", { name: "Close Search", exact: true })
      .click();
    await verifyGitPersistence(page);
    await verifyPdfNavigation(page, peer);
    assert.ok(
      projectChanges > changesBeforeCompile,
      "The peer received a project change during compile",
    );
    await editor.click();
    await editor.press("ControlOrMeta+f");
    const mainRegion = page.getByRole("region", { name: "File main.tex" });
    await mainRegion.getByRole("search", { name: "Find in file" }).waitFor();
    await mainRegion.getByRole("button", { name: "Close find" }).click();
    await editor.click();
    await page
      .getByRole("toolbar", { name: "Workspace panels", exact: true })
      .getByRole("button", { name: "Symbols", exact: true })
      .click();
    const symbols = page.getByRole("region", { name: "Symbols" });
    await symbols.getByLabel("Search symbols", { exact: true }).fill("alpha");
    await symbols
      .getByRole("button", { name: /\\alpha/ })
      .first()
      .click();
    await editor.getByText(/\\alpha/).waitFor();
    await page
      .getByRole("button", { name: "Close Symbols", exact: true })
      .click();
    await editor.press("ControlOrMeta+z");
    await editor
      .getByText("Solid Worker says hello.", { exact: true })
      .waitFor();
    await verifyLiveReview(page, browser);
    await verifyFiles(page, peer);
    await verifyDock(page);
    await verifyGuestSharing(page, browser);
  } finally {
    await peer.close();
  }
  await page.getByRole("link", { name: "All projects", exact: true }).click();
  await page.waitForURL(new URL("/projects", origin).href);
  const cards = page.getByRole("list", { name: "Project cards" });
  await cards
    .getByRole("img", { name: "First PDF page" })
    .waitFor({ timeout: 15000 });
  await page.setViewportSize({ width: 375, height: 812 });
  const card = projectRow(page, projectName);
  const cardBox = await card.boundingBox();
  const actions = await card
    .getByRole("button", { name: `Actions for ${projectName}` })
    .boundingBox();
  assert.ok(
    cardBox &&
      actions &&
      actions.x + actions.width / 2 <= cardBox.x + cardBox.width,
    "Long titles keep the menu on its own card",
  );
  await page.setViewportSize(desktop);
  await page.getByRole("button", { name: "List view" }).click();
  await page.getByRole("row").filter({ hasText: projectName }).waitFor();
  await page.getByRole("button", { name: "Card view" }).click();
  await cards.waitFor();
  console.log(
    "Project creation, collaborative edits, compilation, and PDF preview passed.",
  );
}

async function verifyGitPersistence(page: Page) {
  const navigation = page.getByRole("navigation", {
    name: "Project navigation",
  });
  await navigation.getByRole("button", { name: /^(Worktree|main)$/ }).click();
  const git = page.getByRole("region", { name: "Git repository" });
  await git.getByRole("tab", { name: /^Changes\b/ }).click();
  const source = git.getByRole("listitem").filter({ hasText: "main.tex" });
  await source.getByRole("button", { name: "Stage", exact: true }).click();
  await source.getByRole("button", { name: "Unstage" }).click();
  await source.getByRole("button", { name: "Stage", exact: true }).click();
  await source.getByRole("button", { name: "Unstage" }).waitFor();
  const untracked = await git
    .getByRole("listitem")
    .filter({
      has: page.getByRole("button", { name: "Stage", exact: true }),
    })
    .allTextContents();
  for (const line of untracked) {
    const row = git.getByRole("listitem").filter({ hasText: line.trim() });
    await row.getByRole("button", { name: "Stage", exact: true }).click();
  }
  const message = "Persist a local commit";
  await git.getByPlaceholder("Describe your changes…").fill(message);
  await git.getByRole("button", { name: "Commit changes" }).click();
  await git.getByRole("tab", { name: /^History\b/ }).click();
  await git.getByText(message, { exact: true }).waitFor();
  await git.getByRole("tab", { name: /^Changes\b/ }).click();
  await git
    .getByRole("textbox", { name: "New branch name" })
    .fill("review-edits");
  await git.getByRole("button", { name: "Create", exact: true }).click();
  await navigation
    .getByRole("button", { name: "review-edits", exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Close Git", exact: true }).click();
  await navigation
    .getByRole("button", { name: "review-edits", exact: true })
    .click();
  await git.getByRole("tab", { name: /^History\b/ }).click();
  await git.getByText(message, { exact: true }).waitFor();
  await git.getByRole("tab", { name: /^Changes\b/ }).click();
  await git.getByLabel("Switch branch").click();
  await page.getByRole("option", { name: "main", exact: true }).click();
  await git.getByRole("button", { name: "Checkout", exact: true }).click();
  await navigation.getByRole("button", { name: "main", exact: true }).waitFor();
  await page.getByRole("button", { name: "Close Git", exact: true }).click();
  console.log(
    "Git staging, local commits, and branch switching persisted across requests.",
  );
}

async function verifyPdfNavigation(page: Page, peer: Page) {
  const peerPdf = peer
    .getByRole("tree", { name: "Project files" })
    .getByRole("treeitem", { name: /^main\.pdf\b/ });
  await peerPdf.click();
  await peer.getByLabel("PDF page 1", { exact: true }).waitFor();
  await peer.reload();
  await peerPdf.click();
  await peer.getByLabel("PDF page 1", { exact: true }).waitFor();

  await page.getByRole("tab", { name: "main.tex", exact: true }).click();
  const editor = page.getByLabel("Source for main.tex");
  const line = editor.getByText("Solid Worker says hello.", { exact: true });
  await line.click();
  await page.getByRole("button", { name: "Command palette" }).click();
  await page.getByRole("option", { name: /Show in PDF/ }).click();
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

async function treeMenu(page: Page, item: string, action: string) {
  await page
    .getByRole("tree", { name: "Project files" })
    .getByRole("treeitem", { name: item, exact: true })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

async function verifyFiles(page: Page, peer: Page) {
  const peerTree = peer.getByRole("tree", { name: "Project files" });
  await treeMenu(page, "main.tex", "New folder…");
  await page.getByLabel("New folder name", { exact: true }).fill("notes");
  await page.getByLabel("New folder name", { exact: true }).press("Enter");
  await peerTree
    .getByRole("treeitem", { name: "notes", exact: true })
    .waitFor();
  await treeMenu(page, "main.tex", "New file…");
  await page.getByLabel("New file name", { exact: true }).fill("draft.tex");
  await page.getByLabel("New file name", { exact: true }).press("Enter");
  const draft = page.getByLabel("Source for draft.tex");
  await draft.waitFor();
  await draft.fill("$10^10 + x_12$");
  await page.getByRole("button", { name: "Problems", exact: true }).click();
  await page
    .getByRole("region", { name: "Bottom panel" })
    .getByText(/write \^\{10\}/)
    .first()
    .waitFor();
  await page.getByRole("button", { name: "Close panel", exact: true }).click();
  await draft.fill(String.raw`\begin{itemize}
\item Hello
\end{itemize}`);
  await page.getByRole("button", { name: "Command palette" }).click();
  await page.getByRole("option", { name: /Format document/ }).click();
  await page.waitForFunction(() =>
    [
      ...document.querySelectorAll(
        '[aria-label="Source for draft.tex"] .cm-line',
      ),
    ].some((line) => line.textContent === "  \\item Hello"),
  );
  await draft.fill("This project file follows the move.");
  await peerTree
    .getByRole("treeitem", { name: "draft.tex", exact: true })
    .waitFor();
  await treeMenu(page, "draft.tex", "Rename…");
  await page
    .getByLabel("Rename draft.tex", { exact: true })
    .fill("chapter.tex");
  await page.getByLabel("Rename draft.tex", { exact: true }).press("Enter");
  await treeMenu(page, "chapter.tex", "Cut");
  await treeMenu(page, "notes", "Paste");
  const moveConfirm = page.getByRole("alertdialog", {
    name: "Move chapter.tex?",
  });
  if (await moveConfirm.isVisible().catch(() => false))
    await moveConfirm.getByRole("button", { name: "Move" }).click();
  await page
    .getByLabel("Source for notes/chapter.tex")
    .getByText("This project file follows the move.", { exact: true })
    .waitFor();
  await peerTree
    .getByRole("treeitem", { name: "notes", exact: true })
    .getByRole("treeitem", { name: "chapter.tex", exact: true })
    .waitFor();
  const localFiles = await page.evaluateHandle(() => {
    const transfer = new DataTransfer();
    transfer.items.add(
      new File(["% Uploaded bibliography"], "sources.bib", {
        type: "text/plain",
      }),
    );
    return transfer;
  });
  await page
    .getByRole("region", { name: "Project files", exact: true })
    .dispatchEvent("drop", { dataTransfer: localFiles });
  await localFiles.dispose();
  await treeMenu(page, "sources.bib", "Open");
  await page
    .getByLabel("Source for sources.bib")
    .getByText("% Uploaded bibliography", { exact: true })
    .waitFor();
  const tree = page.getByRole("tree", { name: "Project files" });
  const file = tree.getByRole("treeitem", { name: "sources.bib", exact: true });
  const folder = tree.getByText("notes", { exact: true });
  const target = tree.locator("[data-drop-target]");
  await file.click();
  await page.keyboard.press("Home");
  assert.ok(
    await folder.evaluate((label) =>
      label.closest('[role="treeitem"]')?.matches(":focus"),
    ),
  );
  await file.hover();
  await page.mouse.down();
  await folder.hover();
  await target.waitFor();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await target.waitFor({ state: "detached" });
  await page.getByLabel("Source for sources.bib").waitFor();
  await file.dragTo(folder);
  await peerTree
    .getByRole("treeitem", { name: "notes", exact: true })
    .getByRole("treeitem", { name: "sources.bib", exact: true })
    .waitFor();
  await treeMenu(page, "chapter.tex", "Delete");
  await page
    .getByRole("alertdialog", { name: "Delete notes/chapter.tex?" })
    .getByRole("button", { name: "Delete", exact: true })
    .click();
  await peerTree
    .getByRole("treeitem", { name: "chapter.tex", exact: true })
    .waitFor({ state: "hidden" });
  console.log(
    "File and folder creation, rename and move, upload, and deletion passed across two tabs.",
  );
}

async function verifyDock(page: Page) {
  const before = await page.evaluate(
    () =>
      document.querySelectorAll('[data-slot="dock"] [data-slot="dock-group"]')
        .length,
  );
  await page.getByRole("tab", { name: "sources.bib", exact: true }).click();
  const sourceGroup = page.locator('[data-slot="dock-group"]').filter({
    has: page.getByRole("tab", { name: "sources.bib", exact: true }),
  });
  await sourceGroup
    .getByRole("button", { name: "Split pane", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Split right", exact: true })
    .click();
  await page.waitForFunction(
    (expected) =>
      document.querySelectorAll('[data-slot="dock"] [data-slot="dock-group"]')
        .length === expected,
    before + 1,
    { timeout: 7000 },
  );
  await page
    .getByRole("button", { name: "Close notes/sources.bib", exact: true })
    .click();
  await page
    .getByLabel("Source for main.tex")
    .getByText("Solid Worker says hello.", { exact: true })
    .waitFor();
  console.log("Dock split and close passed.");
}

async function verifyGuestSharing(page: Page, browser: Browser) {
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share this project" });
  await dialog.getByRole("heading", { name: "People with access" }).waitFor();
  assert.equal(
    await page.evaluate(() =>
      document.activeElement?.getAttribute("data-slot"),
    ),
    "input",
    "The share dialog starts in the invite field",
  );
  await page.requestGC();
  await dialog.getByRole("button", { name: "Copy link" }).click();
  const output = dialog.getByLabel("New share link");
  await output.waitFor();
  const url = await output.inputValue();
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
    await dialog
      .getByRole("button", { name: "Revoke View link 1", exact: true })
      .click();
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

function projectRow(page: Page, name: string) {
  return page.locator('tr, ul[aria-label="Project cards"] > li').filter({
    has: page.getByText(name, { exact: true }),
  });
}

async function projectAction(page: Page, name: string, action: string) {
  await page.getByRole("button", { name: `Actions for ${name}` }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

async function verifyImportAndTags(page: Page) {
  await page.goto(new URL("/projects", origin).href, {
    waitUntil: "networkidle",
  });
  await page.getByRole("button", { name: "New project" }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByRole("radio", { name: /Upload/ }).click();
  await dialog
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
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
    .getByRole("button", { name: "Imported Solid project", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Renamed Solid project" }).waitFor();
  await page.keyboard.press("Escape");
  await page
    .getByLabel("Source for imported.tex")
    .getByText("% Imported project contents", { exact: true })
    .waitFor();
  await page.getByRole("link", { name: "All projects", exact: true }).click();
  await projectAction(page, "Imported Solid project", "Edit tags…");
  const tagsDialog = page.getByRole("dialog", { name: "Edit tags" });
  await tagsDialog.getByLabel("Tags").fill("Research, latex, research");
  await tagsDialog.getByRole("button", { name: "Save", exact: true }).click();
  const project = projectRow(page, "Imported Solid project");
  await project
    .getByRole("list", { name: "Tags" })
    .getByText("research", { exact: true })
    .waitFor();
  await page.reload();
  const tags = await project
    .getByRole("list", { name: "Tags" })
    .getByRole("listitem")
    .allTextContents();
  assert.deepEqual(
    tags.map((tag) => tag.trim()),
    ["latex", "research"],
  );
  await page.getByLabel("Filter by tag", { exact: true }).click();
  await page.getByRole("option", { name: "research", exact: true }).click();
  await project.waitFor();
  await projectRow(page, "Renamed Solid project").waitFor({ state: "hidden" });
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await projectRow(page, "Renamed Solid project").waitFor();
  console.log(
    "Project upload opened the uploaded file and private tags persisted after reload.",
  );
}

async function verifyIdleCompilation(page: Page) {
  const projectHref = await projectRow(page, "Imported Solid project")
    .getByRole("link", { name: "Imported Solid project" })
    .getAttribute("href");
  assert.ok(projectHref);
  async function setIdleDelay(label: string) {
    await page.goto(new URL("/settings/preferences", origin).href);
    await page.getByRole("link", { name: "Compile", exact: true }).click();
    await page.getByLabel("Compile after inactivity", { exact: true }).click();
    await saveSettings(page, () =>
      page.getByRole("option", { name: label, exact: true }).click(),
    );
  }
  await setIdleDelay("1 s");
  try {
    await page.goto(new URL(projectHref, origin).href, {
      waitUntil: "networkidle",
    });
    const editor = page.getByLabel("Source for imported.tex");
    await editor.waitFor();
    const automatic = page.waitForResponse(
      (res) =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname.endsWith("/compileSources"),
    );
    await editor.fill(String.raw`\documentclass{article}
\begin{document}
This build started after the editor was idle.
\end{document}`);
    const result = await automatic;
    assert.ok(result.ok());
    await page.getByLabel("PDF page 1").waitFor();
    console.log(
      "Idle compilation saved the edited source and displayed its PDF.",
    );
  } finally {
    await setIdleDelay("Off");
    await page.goto(new URL("/projects", origin).href);
  }
}

async function verifyDraftCheckpoint(page: Page) {
  const opened = page.waitForEvent("websocket", (socket) =>
    /\/api\/collaboration\/[^/]+\/[0-9a-f-]+$/i.test(
      new URL(socket.url()).pathname,
    ),
  );
  await projectRow(page, "Imported Solid project")
    .getByRole("link", { name: "Imported Solid project" })
    .click();
  await page.waitForURL(/\/project\/[0-9a-f-]+$/);
  const projectId = new URL(page.url()).pathname.split("/").at(-1);
  assert.ok(projectId);
  const nodeId = new URL((await opened).url()).pathname.split("/").at(-1);
  assert.ok(nodeId);
  const sourceUrl = new URL(`/api/sources/${projectId}/${nodeId}`, origin).href;
  const savedText = async () => (await page.request.get(sourceUrl)).text();
  const original = await savedText();
  const { resource, access_token } = await authorizeMcp(page, "Allow");
  const client = await connectMcp(resource, access_token);
  const writeExternally = async (content: string) => {
    const result = await client.callTool({
      name: "write_files",
      arguments: { projectId, files: [{ path: "imported.tex", content }] },
    });
    assert.ok(!result.isError, JSON.stringify(result.content));
  };
  const compile = page.getByRole("button", { name: "Compile", exact: true });
  const editor = page.getByLabel("Source for imported.tex");
  const peer = await page.context().newPage();
  try {
    await peer.goto(page.url());
    const peerEditor = peer.getByLabel("Source for imported.tex");
    await peerEditor.waitFor();
    const draft = String.raw`\documentclass{article}
\begin{document}
Checkpoint the synchronized draft.
\end{document}`;
    await editor.fill(draft);
    await peerEditor.getByText("Checkpoint the synchronized draft.").waitFor();
    assert.equal(await savedText(), original);
    await compile.click();
    await page.getByText("Compilation complete.", { exact: true }).waitFor();
    assert.equal(await savedText(), draft);

    await editor.fill(
      draft.replace("Checkpoint the synchronized draft.", "Live edit."),
    );
    await peerEditor.getByText("Live edit.", { exact: true }).waitFor();
    await writeExternally(draft.replace("{article}", "[11pt]{article}"));
    await peerEditor
      .getByText(String.raw`\documentclass[11pt]{article}`, { exact: true })
      .waitFor();
    await peerEditor.getByText("Live edit.", { exact: true }).waitFor();

    await editor.fill("Unsaved collaborator text.");
    await peerEditor.getByText("Unsaved collaborator text.").waitFor();
    await writeExternally("External text.");
    await editor.getByText("Unsaved collaborator text.").waitFor();
    const conflict = page
      .getByRole("alert")
      .filter({ hasText: "The saved revision changed" });
    const peerConflict = peer
      .getByRole("alert")
      .filter({ hasText: "The saved revision changed" });
    await conflict.waitFor();
    await compile.click();
    await page.getByText(/conflicts with its saved revision/).waitFor();
    assert.equal(await savedText(), "External text.");
    await peer.reload();
    await peerConflict.waitFor();
    await conflict.getByRole("button", { name: "Keep live draft" }).click();
    await conflict.waitFor({ state: "hidden" });
    await peerConflict.waitFor({ state: "hidden" });
    await page.getByText("Saved", { exact: true }).waitFor();
    assert.equal(await savedText(), "Unsaved collaborator text.");

    await editor.fill("Abandoned collaborator text.");
    await peerEditor.getByText("Abandoned collaborator text.").waitFor();
    await writeExternally("Replacement text.");
    await conflict.getByRole("button", { name: "Use saved revision" }).click();
    await editor.getByText("Replacement text.", { exact: true }).waitFor();
    await peerEditor.getByText("Replacement text.").waitFor();
    await conflict.waitFor({ state: "hidden" });
    assert.equal(await savedText(), "Replacement text.");
    console.log(
      "Compile checkpointed the synchronized draft. External edits merged, and both conflict choices saved.",
    );
  } finally {
    await client.close();
    await peer.close();
    await page.goto(new URL("/projects", origin).href);
  }
}

async function verifyAgent(page: Page) {
  const fixture = serveWorkersAi(
    Number(process.env.TEXFOLIA_E2E_AI_PORT ?? 8799),
  );
  try {
    await page.goto(new URL("/projects", origin).href, {
      waitUntil: "networkidle",
    });
    await page.getByRole("button", { name: "New project" }).click();
    const dialog = page.getByRole("dialog", { name: "New project" });
    await dialog.getByLabel("Project name").fill("Agent project");
    await dialog.getByRole("button", { name: "Create project" }).click();
    await page.waitForURL(/\/project\/[0-9a-f-]+$/);
    const editor = page.getByLabel("Source for main.tex");
    await editor.fill(String.raw`\documentclass{article}
\begin{document}
Agent target.
\end{document}`);
    await page.getByRole("button", { name: "Compile", exact: true }).click();
    await page.getByText("Compilation complete.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Agent", exact: true }).click();
    const message = page.getByLabel("Message", { exact: true });
    const chat = page.getByRole("list", { name: "Chat messages" });
    const send = async (prompt: string) => {
      await message.fill(prompt);
      await page.getByRole("button", { name: "Send message" }).click();
    };

    await send("Revise the target sentence.");
    await chat.getByText("I handled the target sentence.").waitFor();
    assert.equal(fixture.requests.length, 3);
    await chat
      .getByText("Revise the target sentence", { exact: true })
      .waitFor();
    await editor.getByText("Agent target.", { exact: true }).waitFor();
    await page.reload();
    await chat.getByRole("button", { name: "Approve" }).click();
    await chat.getByText("Applied", { exact: true }).waitFor();
    await editor.getByText("Agent revision.", { exact: true }).waitFor();
    assert.equal(fixture.requests.length, 3, "Approval does not call a model");

    await send("Answer slowly.");
    await chat.getByText(/part 2 /).waitFor();
    await page.reload();
    await chat.getByText(new RegExp(`part ${slowChunks} `)).waitFor();
    assert.equal(await chat.getByText(/part 1 part 2 /).count(), 1);
    assert.equal(fixture.requests.length, 4, "Reconnecting reuses the run");
    await page.getByRole("button", { name: "Send message" }).waitFor();

    await send("Answer slowly again.");
    await chat
      .getByText(/part 2 /)
      .last()
      .waitFor();
    await page.getByRole("button", { name: "Stop", exact: true }).click();
    await page.getByRole("button", { name: "Send message" }).waitFor();
    await page.reload();
    await chat.getByText("Answer slowly again.").waitFor();
    await page.waitForTimeout(3000);
    assert.equal(
      await chat.getByText(new RegExp(`part ${slowChunks} `)).count(),
      1,
      "The stopped run did not finish",
    );
    assert.equal(fixture.requests.length, 5);

    await page
      .getByRole("navigation", { name: "Project navigation" })
      .getByRole("button", { name: /^(Worktree|main)$/ })
      .click();
    const git = page.getByRole("region", { name: "Git repository" });
    await git.getByRole("tab", { name: /^Changes\b/ }).click();
    await git.getByRole("button", { name: "Suggest message" }).click();
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLTextAreaElement>(
          '[placeholder="Describe your changes…"]',
        )?.value === "Revise the target sentence",
    );

    await page.goto(new URL("/settings/usage", origin).href);
    const charge = (prompts: number) =>
      page.getByRole("cell", {
        name: `$-${(prompts * promptCharge).toFixed(4)}`,
      });
    await charge(3).waitFor();
    await charge(1).first().waitFor();
    console.log(
      "The agent proposed an edit, resumed after a reload, stopped on request, suggested a commit message, and recorded usage.",
    );
    await page.goto(new URL("/projects", origin).href);
  } finally {
    await fixture.stop();
  }
}

async function verifyProjectActions(page: Page) {
  await projectAction(page, projectName, "Rename…");
  const rename = page.getByRole("dialog", { name: "Rename project" });
  await rename.getByLabel("Name").fill("Renamed Solid project");
  await rename.getByRole("button", { name: "Save", exact: true }).click();
  await projectAction(page, "Renamed Solid project", "Move to trash");
  await projectRow(page, "Renamed Solid project").waitFor({ state: "hidden" });
  await page.getByRole("link", { name: "Trash", exact: true }).click();
  const trashedProject = projectRow(page, "Renamed Solid project");
  await trashedProject
    .getByRole("button", { name: "Restore", exact: true })
    .click();
  await trashedProject.waitFor({ state: "hidden" });
  await page.getByRole("link", { name: "All projects" }).click();
  await projectRow(page, "Renamed Solid project")
    .getByRole("link", { name: "Renamed Solid project", exact: true })
    .waitFor();
  console.log("Project rename, trash, and restore passed.");
}

async function verifyProjectsSidebar(page: Page) {
  const desktop = page.viewportSize();
  assert.ok(desktop);
  const nav = page.getByRole("navigation", { name: "Projects", exact: true });
  const menu = page.getByRole("button", { name: "Open projects navigation" });
  const drawer = page.getByRole("dialog", { name: "Projects navigation" });
  await nav.waitFor();
  await page.setViewportSize({ width: 360, height: 740 });
  await menu.press("Enter");
  await drawer.waitFor();
  await page.keyboard.press("Escape");
  await drawer.waitFor({ state: "hidden" });
  assert.ok(await menu.evaluate((button) => button.matches(":focus")));

  for (const [current, next, heading] of [
    ["All projects", "Trash", "Trash"],
    ["Trash", "All projects", "Projects"],
  ] as const) {
    await menu.click();
    const selected = drawer.getByRole("link", { name: current, exact: true });
    assert.equal(await selected.getAttribute("aria-current"), "page");
    await drawer.getByRole("link", { name: next, exact: true }).click();
    await drawer.waitFor({ state: "hidden" });
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
  }

  await menu.click();
  await drawer.waitFor();
  await page.setViewportSize(desktop);
  await drawer.waitFor({ state: "hidden" });
  await nav.waitFor();
  assert.equal(await nav.count(), 1);
  console.log("Projects sidebar navigation, focus and resizing passed.");
}

async function verifySettings(page: Page) {
  await page.goto(new URL("/settings/preferences", origin).href);
  await page.getByRole("link", { name: "Compile", exact: true }).click();
  const compileOnSave = page.getByRole("switch", { name: "Compile on save" });
  const label = page.getByText("Compile on save", { exact: true });
  const enabled = await compileOnSave.isChecked();
  const text = await label.boundingBox();
  const box = await compileOnSave.boundingBox();
  assert.ok(text && box && box.x > text.x + text.width);
  await saveSettings(page, () => label.click());
  await page.waitForFunction(
    (checked) =>
      document
        .querySelector('[aria-label="Compile on save"]')
        ?.getAttribute("aria-checked") === String(checked),
    !enabled,
  );
  await page.reload();
  assert.equal(
    await page.getByRole("tablist", { name: "User settings" }).count(),
    0,
  );
  await compileOnSave.waitFor();
  assert.equal(await compileOnSave.isChecked(), !enabled);

  await page.getByRole("link", { name: "Account", exact: true }).click();
  await page.getByRole("heading", { name: "Account", exact: true }).waitFor();
  await page.getByLabel("Display name").fill("Solid settings smoke");
  await page.getByRole("button", { name: "Save profile" }).click();
  await page.getByText("Profile saved.").waitFor();
  await page.reload();
  await page.getByLabel("Display name").waitFor();
  assert.equal(
    await page.getByLabel("Display name").inputValue(),
    "Solid settings smoke",
  );
  assert.equal(
    await page.getByRole("link", { name: "Compile keys", exact: true }).count(),
    0,
  );
  assert.equal(
    (
      await page.request.post(new URL("/api/v1/compile", origin).href, {
        data: {},
        headers: { origin: origin.origin },
      })
    ).status(),
    404,
  );
  await page.getByRole("link", { name: "Connections", exact: true }).click();
  await page
    .getByRole("button", { name: "Connect GitHub", exact: true })
    .waitFor();
  await page.getByText("No apps connected.", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Usage", exact: true }).click();
  await page.getByRole("heading", { name: "Usage", exact: true }).waitFor();
  const aiCap = page.getByLabel("Monthly AI usage (USD)", { exact: true });
  const compileCap = page.getByLabel("Monthly compile time (seconds)", {
    exact: true,
  });
  const storageCap = page.getByLabel("Storage usage (bytes)", { exact: true });
  await aiCap.fill("15.25");
  await compileCap.fill("7200");
  await storageCap.fill("1073741824");
  await page.getByRole("button", { name: "Save limits", exact: true }).click();
  await page.getByText("Usage settings saved.", { exact: true }).waitFor();
  await page.reload();
  assert.equal(await aiCap.inputValue(), "15.25");
  assert.equal(await compileCap.inputValue(), "7200");
  assert.equal(await storageCap.inputValue(), "1073741824");
  await page.getByRole("link", { name: "AI runs", exact: true }).click();
  await page.getByText("No AI runs in this period.", { exact: true }).waitFor();
  await verifyOrganization(page);
  await page.goto(new URL("/projects", origin).href);
  console.log(
    "Editor preferences, account profile, organization, and usage settings passed.",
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
    .getByLabel("Slug", { exact: true })
    .fill(`browser-${randomUUID()}`);
  await page
    .getByRole("button", { name: "Create organization", exact: true })
    .click();
  await page.waitForURL(/\/settings\/billing\?organizationId=/);
  await page.getByRole("heading", { name: /Browser organization/ }).waitFor();
  await page
    .getByRole("button", { name: "Choose Team", exact: true })
    .waitFor();
  await page
    .getByRole("link", { name: "Compare plans", exact: true })
    .waitFor();
  await page.getByRole("link", { name: "Organizations", exact: true }).click();
  const organization = page.locator("section").filter({
    has: page.getByRole("heading", {
      level: 2,
      name: "Browser organization",
      exact: true,
    }),
  });
  await organization
    .getByLabel("Team name", { exact: true })
    .fill("Proofreading");
  await organization
    .getByRole("button", { name: "Create team", exact: true })
    .click();
  await organization
    .getByRole("heading", { name: "Proofreading", exact: true })
    .waitFor();
  console.log("Organization creation and team management passed.");
}

async function authorizeMcp(page: Page, consent: string) {
  const discovered = await fetch(
    new URL("/.well-known/oauth-protected-resource/mcp", origin),
  );
  assert.ok(discovered.ok);
  const resourceMetadata = await discovered.json();
  const resource = new URL("/mcp", origin).href;
  assert.equal(resourceMetadata.resource, resource);
  assert.deepEqual(resourceMetadata.authorization_servers, [
    new URL("/api/auth", origin).href,
  ]);

  const issuer = await fetch(
    new URL("/.well-known/oauth-authorization-server/api/auth", origin),
  );
  assert.ok(issuer.ok);
  const endpoints = await issuer.json();
  for (const key of [
    "registration_endpoint",
    "authorization_endpoint",
    "token_endpoint",
    "revocation_endpoint",
  ]) {
    assert.equal(new URL(endpoints[key]).origin, origin.origin);
  }

  const callback = new URL("/mcp-client-callback", origin);
  callback.hostname = "127.0.0.1";
  const scope = "openid offline_access mcp:read mcp:write";
  const registered = await fetch(endpoints.registration_endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "Texfolia browser regression client",
      application_type: "native",
      redirect_uris: [callback.href],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      scope,
    }),
  });
  assert.equal(registered.status, 201, "Dynamic registration succeeded");
  const { client_id } = await registered.json();
  assert.ok(typeof client_id === "string" && client_id);

  const verifier = randomBytes(32).toString("base64url");
  const state = randomUUID();
  const authorization = new URL(endpoints.authorization_endpoint);
  authorization.search = new URLSearchParams({
    client_id,
    response_type: "code",
    redirect_uri: callback.href,
    resource,
    scope,
    state,
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  const consentPage = await page.context().newPage();
  let code: string | null;
  try {
    await consentPage.route(`${callback.href}?*`, (route) =>
      route.fulfill({ body: "OAuth callback received" }),
    );
    await consentPage.goto(authorization.href, { waitUntil: "networkidle" });
    await consentPage
      .getByRole("button", { name: consent, exact: true })
      .click();
    await consentPage.waitForURL((url) => url.pathname === callback.pathname);
    const parameters = new URL(consentPage.url()).searchParams;
    assert.equal(parameters.get("state"), state);
    code = parameters.get("code");
  } finally {
    await consentPage.close();
  }
  assert.ok(code, "The registered redirect URI received a code");

  function postForm(url: string, fields: Record<string, string>) {
    return fetch(url, {
      method: "POST",
      body: new URLSearchParams({ ...fields, client_id }),
    });
  }
  const exchanged = await postForm(endpoints.token_endpoint, {
    grant_type: "authorization_code",
    code,
    code_verifier: verifier,
    redirect_uri: callback.href,
    resource,
  });
  assert.ok(exchanged.ok, `Code exchange returned ${exchanged.status}`);
  const { access_token, refresh_token, scope: grant } = await exchanged.json();
  assert.ok(
    typeof access_token === "string" && typeof refresh_token === "string",
  );
  return {
    endpoints,
    resource,
    postForm,
    access_token,
    refresh_token,
    scopes: grant.split(" "),
  };
}

async function connectMcp(resource: string, token: string) {
  const client = new Client({
    name: "texfolia-browser-regression",
    version: "1.0.0",
  });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(resource), {
      authProvider: { token: async () => token },
    }),
  );
  return client;
}

async function verifyMcpOAuth(page: Page) {
  const { endpoints, resource, postForm, access_token, refresh_token, scopes } =
    await authorizeMcp(page, "Allow read only");
  assert.ok(scopes.includes("mcp:read"));
  assert.ok(!scopes.includes("mcp:write"));

  const client = await connectMcp(resource, access_token);
  try {
    assert.ok(
      (await client.listTools()).tools.some(
        (tool) => tool.name === "list_projects",
      ),
    );
    const read = await client.callTool({
      name: "list_projects",
      arguments: {},
    });
    assert.ok(!read.isError);
    const write = await client.callTool({
      name: "create_project",
      arguments: {
        name: "Forbidden project",
        files: [{ path: "main.tex", content: "Hello." }],
      },
    });
    assert.equal(write.isError, true);
  } finally {
    await client.close();
  }

  const refreshed = await postForm(endpoints.token_endpoint, {
    grant_type: "refresh_token",
    refresh_token,
    resource,
  });
  assert.ok(refreshed.ok, `Token refresh returned ${refreshed.status}`);
  const rotated = await refreshed.json();
  assert.ok(typeof rotated.refresh_token === "string");
  const revoked = await postForm(endpoints.revocation_endpoint, {
    token: rotated.refresh_token,
    token_type_hint: "refresh_token",
  });
  assert.ok(revoked.ok);
  const denied = await postForm(endpoints.token_endpoint, {
    grant_type: "refresh_token",
    refresh_token: rotated.refresh_token,
    resource,
  });
  assert.equal(denied.status, 400);
  assert.equal((await denied.json()).error, "invalid_grant");
  console.log(
    "MCP OAuth discovery, consent, code exchange, read scope, refresh, and revocation passed.",
  );
}

const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors: Error[] = [];
  page.on("pageerror", (error) => errors.push(error));
  await verifySiteNavigation(page);
  await signIn(page);
  await page.goto(origin.href, { waitUntil: "networkidle" });
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Projects" })
    .click();
  await page.waitForURL(new URL("/projects", origin).href);
  await chooseAppTheme(page);
  await verifyThemeBoundary(page);
  await verifyWorkspace(page, browser);
  await verifyProjectActions(page);
  await verifyProjectsSidebar(page);
  await verifyImportAndTags(page);
  await verifyIdleCompilation(page);
  await verifySettings(page);
  await verifyDraftCheckpoint(page);
  await verifyMcpOAuth(page);
  await verifyAgent(page);
  await page.getByRole("heading", { name: "Projects", exact: true }).waitFor();
  await page.getByRole("button", { name: /@example\.com$/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.waitForURL(new URL("/login", origin).href, { timeout: 15000 });
  assert.deepEqual(errors, []);
  console.log("Browser workflows and sign-out passed.");
} finally {
  await browser.close();
}
