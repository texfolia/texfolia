import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rmdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
  type APIRequestContext,
  type BrowserContext,
  expect,
  type Page,
  test as base,
} from "@playwright/test";

export { expect };

// Miniflare writes each sent email's text part to a file here.
const emailDir = join(import.meta.dirname, "../apps/web/.cloudflare/tmp/email");

async function sentEmails() {
  const files = await readdir(emailDir, { recursive: true }).catch(
    () => [] as string[],
  );
  return files.filter((file) => file.endsWith(".txt"));
}

/**
 * Runs `request` and returns the sign-in code it emailed. The email doesn't
 * name its recipient, so workers ask for codes one at a time.
 */
export async function requestCode(request: () => Promise<unknown>) {
  const { outputDir } = base.info().project;
  const lock = join(outputDir, "sign-in.lock");
  await mkdir(outputDir, { recursive: true });
  await expect(() => mkdir(lock)).toPass({ intervals: [50] });
  try {
    const before = new Set(await sentEmails());
    await request();
    for (;;) {
      const sent = (await sentEmails()).find((file) => !before.has(file));
      const text = sent && (await readFile(join(emailDir, sent), "utf8"));
      const code = text && /\b\d{6}\b/.exec(text)?.[0];
      if (code) return code;
      await sleep(50);
    }
  } finally {
    await rmdir(lock);
  }
}

/** Creates an account and signs the context in to it. */
export async function signUp(request: APIRequestContext, origin: string) {
  const email = `e2e-${randomUUID()}@example.com`;
  const headers = { origin };
  const code = await requestCode(async () => {
    const response = await request.post(
      "/api/auth/email-otp/send-verification-otp",
      { data: { email, type: "sign-in" }, headers },
    );
    expect(response).toBeOK();
  });
  const response = await request.post("/api/auth/sign-in/email-otp", {
    data: { email, otp: code },
    headers,
  });
  expect(response).toBeOK();
  return email;
}

type Fixtures = {
  /** The email of a new account that `page` is signed in to. */
  account: string;
  /** Another signed-in account in its own browser context. */
  colleague: { page: Page; email: string };
  noPageErrors: void;
};

export const test = base.extend<Fixtures>({
  account: async ({ context, baseURL }, use) => {
    await use(await signUp(context.request, baseURL!));
  },
  colleague: async ({ browser, baseURL }, use) => {
    const context = await browser.newContext({ baseURL });
    const email = await signUp(context.request, baseURL!);
    await use({ page: await context.newPage(), email });
    await context.close();
  },
  noPageErrors: [
    async ({ context }, use) => {
      const errors: Error[] = [];
      context.on("weberror", (error) => errors.push(error.error()));
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

/** Opens a project created with `source` as its main.tex. */
export async function createProject(page: Page, name: string, source?: string) {
  await page.goto("/projects", { waitUntil: "networkidle" });
  await page.getByRole("button", { name: "New project" }).click();
  const dialog = page.getByRole("dialog", { name: "New project" });
  await dialog.getByLabel("Project name").fill(name);
  await dialog.getByRole("button", { name: "Create project" }).click();
  await page.waitForURL(/\/project\/[0-9a-f-]+$/);
  const editor = page.getByLabel("Source for main.tex");
  await editor.waitFor();
  if (source) await editor.fill(source);
  return editor;
}

export function fileTree(page: Page) {
  return page.getByRole("tree", { name: "Project files" });
}

export async function treeMenu(page: Page, item: string, action: string) {
  await fileTree(page)
    .getByRole("treeitem", { name: item, exact: true })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

export async function newFile(page: Page, name: string) {
  await treeMenu(page, "main.tex", "New file…");
  const input = page.getByLabel("New file name", { exact: true });
  await input.fill(name);
  await input.press("Enter");
  const editor = page.getByLabel(`Source for ${name}`);
  await editor.waitFor();
  return editor;
}

export function article(body: string) {
  return String.raw`\documentclass{article}
\begin{document}
${body}
\end{document}`;
}

export async function compile(page: Page) {
  await page.getByRole("button", { name: "Compile", exact: true }).click();
  await expect(
    page.getByText("Compilation complete.", { exact: true }),
  ).toBeVisible({ timeout: 45_000 });
}

export async function runCommand(page: Page, name: RegExp) {
  await page.getByRole("button", { name: "Command palette" }).click();
  await page.getByRole("option", { name }).click();
}

export async function openPanel(page: Page, name: string) {
  await page
    .getByLabel("Project status", { exact: true })
    .getByRole("button", { name, exact: true })
    .click();
}

/** Runs an action that saves through a server function and waits for it. */
export async function saved(page: Page, action: () => Promise<void>) {
  const response = page.waitForResponse(
    (candidate) =>
      new URL(candidate.url()).pathname.startsWith("/_serverFn/") &&
      candidate.request().method() === "POST",
  );
  await action();
  expect((await response).ok()).toBe(true);
}

/** Opens the page's project in another tab of `context`. */
export async function openTab(context: BrowserContext, page: Page) {
  const tab = await context.newPage();
  await tab.goto(page.url());
  return tab;
}

/** Chooses a command in the menu bar, such as Format, Text, Bold. */
export async function menuCommand(page: Page, ...path: string[]) {
  for (const name of path)
    await page
      .getByRole("menuitem", { name: new RegExp(`^${name}(?! [a-z])`) })
      .last()
      .click();
}
