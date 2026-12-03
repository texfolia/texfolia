import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";
import * as v from "valibot";
import * as Y from "yjs";

import {
  decodeClientMessage,
  decodeMultiplexClientMessage,
  encodeMultiplexServerMessage,
  encodeServerMessage,
  multiplexCollaborationProtocol,
  protocolSearchParam,
} from "#/lib/collaboration";
import { appearanceStorageKey } from "#/lib/editor/themes/themes";

import type { ProjectDetails } from "../src/lib/projects/project.functions";
import { accountSettingsFixture } from "./account-settings-fixture";
import { createWorkspaceServer } from "./editor-runtime/workspace-server";

const projectId = crypto.randomUUID();
const rootId = crypto.randomUUID();
const mainId = crypto.randomUUID();
const source =
  "\\documentclass{article}\n\\begin{document}\nHello themes\n\\end{document}";
const project: ProjectDetails = {
  id: projectId,
  ownerId: "upload-test",
  organizationId: null,
  name: "Theme preview",
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
  formatIndent: 2,
  formatWrap: true,
  formatWidth: 80,
  spellcheckLanguage: "en-US",
  grammarCheck: true,
  engine: "pdflatex",
  mainFile: null,
  organizationRole: null,
  role: "editor",
  canWrite: true,
  canComment: true,
  nodes: [
    { id: rootId, projectId, parentId: null, name: "root", kind: "folder" },
    { id: mainId, projectId, parentId: rootId, name: "main.tex", kind: "text" },
  ],
  sourceContents: { [mainId]: source },
  commentsVersion: "0:0",
  gitVersion: "",
  sourceVersions: { [mainId]: { objectKey: null, updatedAt: 0 } },
};
const doc = new Y.Doc();
doc.getText("source").insert(0, source);
let formattingSaves = 0;
let rejectFormatting = false;
const account = accountSettingsFixture();
const backend = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  websocket: {
    data: { events: false, multiplex: false, account: false },
    close(socket) {
      account.close(socket);
    },
    open(socket) {
      if (socket.data.account) return account.open(socket);
      if (socket.data.events)
        socket.send(
          '{"revision":0,"current":null,"latestBuild":null,"stale":false,"artifacts":null}',
        );
    },
    message(socket, raw) {
      if (socket.data.account) return account.message(socket, raw);
      if (raw === "ping") {
        socket.send("pong");
        return;
      }
      if (socket.data.multiplex) {
        const message = decodeMultiplexClientMessage(raw);
        if (message.type === "sync")
          socket.send(
            encodeMultiplexServerMessage({
              type: "sync",
              nodeId: message.nodeId,
              update: Y.encodeStateAsUpdate(doc),
              vector: Y.encodeStateVector(doc),
              dirty: true,
              objectKey: null,
              canWrite: true,
              user: { name: "Theme test", color: "#123456" },
            }),
          );
        return;
      }
      const message = decodeClientMessage(raw);
      if (message.type === "sync")
        socket.send(
          encodeServerMessage({
            type: "sync",
            update: Y.encodeStateAsUpdate(doc),
            vector: Y.encodeStateVector(doc),
            dirty: true,
            objectKey: null,
            canWrite: true,
            user: { name: "Theme test", color: "#123456" },
          }),
        );
    },
  },
  async fetch(request, server) {
    const url = new URL(request.url);
    if (url.pathname === "/fixture/formatting") {
      if (rejectFormatting)
        return new Response("Project settings unavailable", { status: 503 });
      const data = v.parse(
        (await import("#/lib/projects")).updateProjectFormattingSchema,
        await request.json(),
      );
      formattingSaves++;
      project.formatIndent = data.formatting.indent;
      project.formatWrap = data.formatting.wrap;
      project.formatWidth = data.formatting.width;
      return Response.json(data.formatting);
    }
    if (url.pathname === account.path)
      return server.upgrade(request, {
        data: { events: false, multiplex: true, account: true },
      })
        ? undefined
        : new Response(null, { status: 400 });
    if (url.pathname.startsWith("/api/collaboration/")) {
      const multiplex =
        url.searchParams.get(protocolSearchParam) ===
        multiplexCollaborationProtocol;
      if (
        server.upgrade(request, {
          data: { events: false, multiplex, account: false },
        })
      )
        return;
      return new Response(null, { status: 400 });
    }
    if (
      url.pathname === "/fixture/project" ||
      url.pathname.endsWith("/metadata")
    )
      return Response.json(project);
    if (url.searchParams.has("events"))
      return server.upgrade(request, {
        data: { events: true, multiplex: false, account: false },
      })
        ? undefined
        : new Response(null, { status: 426 });
    if (url.searchParams.has("changed"))
      return new Response(null, { status: 204 });
    return new Response(null, { status: 404 });
  },
});
const vite = await createWorkspaceServer({ backend: backend.url });
const browser = await chromium.launch({ headless: true });
const screenshots = fileURLToPath(
  new URL("../../../.audit/nat-310/", import.meta.url),
);
await mkdir(screenshots, { recursive: true });
let debugPage: import("playwright").Page | undefined;
try {
  await vite.listen();
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    colorScheme: "light",
  });
  debugPage = page;
  page.setDefaultTimeout(10_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const key = appearanceStorageKey("upload-test");
  const stored = () => page.evaluate((key) => localStorage.getItem(key), key);
  const background = () =>
    page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--background"),
    );
  const editorBackground = () =>
    page
      .locator(".cm-editor")
      .first()
      .evaluate((editor) => getComputedStyle(editor).backgroundColor);
  const open = async () => {
    await page.locator('.cm-content[contenteditable="true"]').waitFor();
    await page.keyboard.press("ControlOrMeta+,");
    await page
      .getByRole("dialog", { name: "Settings", exact: true })
      .waitFor()
      .catch(async (error: unknown) => {
        console.error(await page.locator("body").innerText());
        throw error;
      });
  };
  const settings = page.getByRole("dialog", {
    name: "Settings",
    exact: true,
  });
  const button = (name: string) =>
    settings.getByRole("button", { name, exact: true });
  const blur = async () => {
    await button("Appearance").focus();
    await button("Appearance").hover();
    const selected = await settings
      .getByRole("group", { name: "Theme", exact: true })
      .locator('button[aria-pressed="true"]')
      .getAttribute("aria-label");
    await page.waitForFunction(
      (name) =>
        document.documentElement.dataset.appTheme ===
        (name === "Follow system appearance" ? "GitHub Light" : name),
      selected,
    );
  };
  const themeName = () =>
    page.evaluate(() => document.documentElement.dataset.appTheme);
  await page.goto(vite.resolvedUrls?.local[0] ?? "");
  await page.locator('.cm-content[contenteditable="true"]').waitFor();
  const original = await stored();
  assert(original);
  const lightBackground = await background();
  await open();
  assert.equal(await settings.count(), 1, "Editor Settings is a dialog");
  const overlay = page.locator('[data-slot="dialog-overlay"]');
  assert.notEqual(
    await overlay.evaluate(
      (element) => getComputedStyle(element).backgroundColor,
    ),
    "rgba(0, 0, 0, 0)",
    "Dialog has a dimmed overlay",
  );

  // The cached copy of settings.json and keybindings.json over the defaults.
  const preferencesKey = "texfolia.settings.v3:upload-test";
  const preferencesStorage = () =>
    page.evaluate((key) => localStorage.getItem(key), preferencesKey);
  const originalPreferences = await preferencesStorage();
  await button("Editor").click();
  const font = settings.getByRole("spinbutton", { name: "Editor font size" });
  await font.fill("");
  await font.pressSequentially("20");
  assert.equal(
    await preferencesStorage(),
    originalPreferences,
    "Editor draft does not persist",
  );
  assert.equal(
    await page
      .locator(".cm-content")
      .first()
      .evaluate((element) => getComputedStyle(element).fontSize),
    "13px",
    "Editor reads committed font until Apply",
  );
  await page.keyboard.press("Escape");
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Keep editing" })
    .click();
  assert.equal(await font.inputValue(), "20");
  await button("Apply").click();
  assert.equal(JSON.parse((await preferencesStorage())!).editor.fontSize, 20);
  assert.equal(await button("Apply").isDisabled(), true);
  await font.fill("18");
  await overlay.click({ position: { x: 5, y: 5 } });
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Discard" })
    .click();
  await settings.waitFor({ state: "detached" });
  assert.equal(JSON.parse((await preferencesStorage())!).editor.fontSize, 20);
  await open();
  await button("Keyboard shortcuts").click();
  const recordSidebar = settings.getByRole("button", {
    name: "Record Toggle sidebar",
    exact: true,
  });
  await recordSidebar.click();
  await page.keyboard.press("ControlOrMeta+B");
  await page.keyboard.press("Enter");
  await settings
    .getByRole("alert")
    .filter({ hasText: "Resolve conflicting bindings" })
    .waitFor();
  await button("Apply").click();
  // Only changed bindings are saved, so the default leaves no entry.
  assert.equal(
    JSON.parse((await preferencesStorage())!).shortcuts.sidebar,
    undefined,
    "Conflicting draft remains uncommitted",
  );
  await settings
    .getByRole("button", { name: "Reset Toggle sidebar", exact: true })
    .click();
  const recordBold = settings.getByRole("button", {
    name: "Record Bold",
    exact: true,
  });
  await recordBold.click();
  await page.keyboard.press("ControlOrMeta+Shift+J");
  await page.keyboard.press("Enter");
  await button("Save").click();
  await settings.waitFor({ state: "detached" });
  await page.locator(".cm-content").first().focus();
  await page.keyboard.press("ControlOrMeta+Shift+J");
  assert(
    (await page.locator(".cm-content").first().innerText()).includes(
      "\\textbf{}",
    ),
    "Editor honors remapped Bold",
  );
  await open();
  await button("Appearance").click();

  const waitUntil = async (ready: () => boolean) => {
    for (let i = 0; i < 40 && !ready(); i++) await Bun.sleep(25);
  };
  await settings.getByRole("button", { name: "Project", exact: true }).click();
  const indent = settings.getByRole("spinbutton", {
    name: "Indent width",
    exact: true,
  });
  await indent.fill("4");
  await waitUntil(() => project.formatIndent === 4);
  assert.equal(project.formatIndent, 4, "Project setting saves immediately");
  assert.equal(formattingSaves, 1);
  assert.equal(await button("Apply").isDisabled(), true);
  const width = settings.getByRole("spinbutton", {
    name: "Maximum line width",
    exact: true,
  });
  rejectFormatting = true;
  await width.fill("100");
  await settings
    .getByRole("alert")
    .filter({ hasText: "Project settings unavailable" })
    .waitFor();
  assert.equal(
    await settings.count(),
    1,
    "Failed project save keeps the dialog open",
  );
  assert.equal(project.formatWidth, 80);
  assert.equal(
    await width.inputValue(),
    "80",
    "Failed project save rolls back the control",
  );
  rejectFormatting = false;
  await width.fill("100");
  await waitUntil(() => project.formatWidth === 100);
  assert.equal(project.formatWidth, 100);
  await page.keyboard.press("Escape");
  await settings.waitFor({ state: "detached" });
  await open();
  await button("Dracula").hover();
  await page.waitForFunction(
    () => document.documentElement.dataset.appTheme === "Dracula",
  );
  assert.equal(await background(), "#282a36");
  assert.equal(await editorBackground(), "rgb(40, 42, 54)");
  assert.equal(await stored(), original, "Hover never persists");
  await blur();
  assert.equal(
    await background(),
    lightBackground,
    "Leaving hover restores committed theme",
  );
  await button("Nord").focus();
  await page.waitForFunction(
    () => document.documentElement.dataset.appTheme === "Nord",
  );
  assert.equal(await stored(), original, "Keyboard focus never persists");
  await blur();
  assert.equal(await background(), lightBackground);
  await button("Dracula").click();
  await blur();
  assert.equal(await themeName(), "Dracula", "Click selects a live draft");
  assert.equal(await stored(), original, "Click never persists");
  await button("Nord").hover();
  await blur();
  assert.equal(
    await themeName(),
    "Dracula",
    "Leaving preview restores current draft",
  );
  await button("Keyboard shortcuts").click();
  await settings
    .getByRole("heading", { name: "Keyboard shortcuts", exact: true })
    .waitFor();
  await button("Appearance").click();
  assert.equal(await button("Dracula").getAttribute("aria-pressed"), "true");
  await button("Apply").click();
  assert.equal(JSON.parse((await stored())!).selection.id, "dracula");
  assert.equal(await settings.count(), 1, "Apply keeps panel open");
  assert.equal(
    await button("Apply").isDisabled(),
    true,
    "Apply clears dirty state",
  );
  const applied = await stored();
  // The account is the source of truth: when this browser's copy cannot be
  // written, the appearance is still saved.
  await page.evaluate((key) => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (storageKey, value) {
      if (storageKey === key) throw new Error("Storage full");
      return setItem.call(this, storageKey, value);
    };
  }, key);
  await button("Nord").click();
  await button("Save").click();
  await settings.waitFor({ state: "detached" });
  assert.equal(
    JSON.parse(account.text("settings"))["appearance.theme"],
    "nord",
    "Appearance is saved to the account",
  );
  assert.equal(await stored(), applied, "This browser's copy was refused");
  await page.reload();
  await page.locator('.cm-content[contenteditable="true"]').waitFor();
  await page.waitForFunction(
    () => document.documentElement.dataset.appTheme === "Nord",
  );
  await open();
  await button("Dracula").click();
  await button("Save").click();
  await settings.waitFor({ state: "detached" });
  await open();

  await button("Nord").click();
  await button("Cancel").click();
  await settings.waitFor({ state: "detached" });
  assert.equal(await themeName(), "Dracula");
  assert.equal(
    await stored(),
    applied,
    "Cancel preserves the committed appearance",
  );
  await open();
  await button("Nord").click();
  const close = settings.getByRole("button", { name: "Close", exact: true });
  await close.click();
  const guard = page.getByRole("alertdialog");
  await guard.waitFor();
  await guard
    .getByRole("button", { name: "Keep editing", exact: true })
    .click();
  await guard.waitFor({ state: "detached" });
  await close.click();
  await guard.getByRole("button", { name: "Apply", exact: true }).click();
  await guard.waitFor({ state: "detached" });
  assert.equal(
    await settings.count(),
    1,
    "Close-guard Apply keeps Settings open",
  );
  assert.equal(await button("Apply").isDisabled(), true);
  assert.equal(JSON.parse((await stored())!).selection.id, "nord");
  await button("Dracula").click();
  await close.click();
  await guard.getByRole("button", { name: "Discard", exact: true }).click();
  await settings.waitFor({ state: "detached" });
  assert.equal(await themeName(), "Nord");
  await open();
  await button("Dracula").click();
  await button("Save").click();
  await settings.waitFor({ state: "detached" });
  assert.equal(JSON.parse((await stored())!).selection.id, "dracula");
  await page.reload();
  await page.locator('.cm-content[contenteditable="true"]').waitFor();
  assert.equal(await themeName(), "Dracula", "Saved selection survives reload");
  await open();
  await blur();
  // Dialogs are transient and reopen cleanly after reload.
  await page.reload();
  await open();
  await blur();
  await page.screenshot({ path: `${screenshots}/settings-dark.png` });
  await button("GitHub Light").hover();
  await page.screenshot({ path: `${screenshots}/settings-light-preview.png` });
  await button("Cancel").click();
  await settings.waitFor({ state: "detached" });
  await page.setViewportSize({ width: 390, height: 844 });
  await open();
  await blur();
  assert(
    await settings.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
    "Settings fits narrow workspace",
  );
  await page.screenshot({ path: `${screenshots}/settings-mobile.png` });
  await button("Cancel").click();
  await settings.waitFor({ state: "detached" });
  // The account's appearance wins over a stale copy in this browser.
  const accountTheme = JSON.parse(account.text("settings"))["appearance.theme"];
  assert.equal(
    typeof accountTheme,
    "string",
    "Appearance is saved to the account",
  );
  await page.evaluate((key) => {
    localStorage.setItem(
      key,
      JSON.stringify({ selection: { kind: "system" }, pdfMode: "original" }),
    );
  }, key);
  await page.reload();
  await page.locator('.cm-content[contenteditable="true"]').waitFor();
  await page.waitForFunction(
    (id) =>
      JSON.parse(localStorage.getItem(id.key) ?? "{}").selection?.id ===
      id.theme,
    { key, theme: accountTheme },
  );

  // Another device changes settings.json; this tab follows it.
  account.set("settings", '{ "editor.fontSize": 22 }\n');
  await page.waitForFunction(
    (key) =>
      JSON.parse(localStorage.getItem(key) ?? "{}").editor?.fontSize === 22,
    preferencesKey,
  );
  // A settings.json with a syntax error is not overwritten from the UI, and
  // project settings still save.
  account.set("settings", "{broken");
  await open();
  await button("Editor").click();
  await settings
    .getByRole("spinbutton", { name: "Editor font size" })
    .fill("15");
  await button("Apply").click();
  await settings
    .getByRole("alert")
    .filter({ hasText: "settings.json has errors" })
    .waitFor();
  assert.equal(account.text("settings"), "{broken");
  await settings.getByRole("button", { name: "Project", exact: true }).click();
  await settings
    .getByRole("spinbutton", { name: "Indent width", exact: true })
    .fill("6");
  await waitUntil(() => project.formatIndent === 6);
  assert.equal(
    project.formatIndent,
    6,
    "A broken settings.json does not block project saves",
  );
  await button("Cancel").click();
  await settings.waitFor({ state: "detached" });

  // settings.json in the JSON view: edits apply at once and reach the account.
  account.set("settings", '{\n  "editor.fontSize": 22\n}\n');
  await open();
  await button("JSON").click();
  const json = settings.locator('[aria-label="settings.json"] .cm-content');
  await json.filter({ hasText: "22" }).waitFor();
  await json.click();
  // After 22, on the second line.
  await page.keyboard.press("ControlOrMeta+Home");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("End");
  await page.keyboard.insertText(',\n  "editor.wrapLines": false');
  await page
    .waitForFunction(
      (key) =>
        JSON.parse(localStorage.getItem(key) ?? "{}").editor?.wrapLines ===
        false,
      preferencesKey,
    )
    .catch((error: unknown) => {
      console.error(account.text("settings"));
      throw error;
    });
  assert.deepEqual(JSON.parse(account.text("settings")), {
    "editor.fontSize": 22,
    "editor.wrapLines": false,
  });
  // An invalid entry is marked and ignored.
  await settings.getByRole("tab", { name: "keybindings.json" }).click();
  account.set("keybindings", '{ "save": "Mod+Nope+Nope" }\n');
  await settings.locator(".cm-lintRange-warning").first().waitFor();
  await button("Cancel").click();
  await settings.waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  console.info(
    "Settings/theme UI passed: dialog, editor drafts, shortcut recording/conflicts/remapping, hover/focus, editor and workspace preview, draft restoration, Apply/Save/Cancel, Esc/overlay/X close guards, reload, account sync, the JSON view, and narrow layout",
  );
} catch (error) {
  console.error(await debugPage?.locator("body").innerText());
  await debugPage?.screenshot({ path: `${screenshots}/failure.png` });
  throw error;
} finally {
  await browser.close();
  await vite.close();
  await backend.stop(true);
  doc.destroy();
}
