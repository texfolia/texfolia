import assert from "node:assert/strict";

import { chromium } from "playwright";
import * as v from "valibot";
import * as Y from "yjs";

import {
  type CompileMessage,
  type CompileReply,
  decodeClientMessage,
  decodeCompileMessage,
  decodeMultiplexClientMessage,
  encodeCompileReply,
  encodeMultiplexServerMessage,
  encodeServerMessage,
  multiplexCollaborationProtocol,
  protocolSearchParam,
} from "#/lib/collaboration/protocol";
import { projectNodePaths, renamedProjectNodes } from "#/lib/projects/paths";
import {
  createNodeSchema,
  renameNodeSchema,
} from "#/lib/projects/project.schema";
import { decodeSource, hashSource, sourceHashFromKey } from "#/lib/storage";

import type { ProjectDetails } from "../src/lib/projects/project.functions";
import {
  compileOnCompiler,
  type Files,
  removeProject,
  saveProject,
} from "./compiler-client";
import type { UploadTest } from "./editor-runtime/browser";
import { createWorkspaceServer } from "./editor-runtime/workspace-server";

declare global {
  interface Window {
    uploadTest: UploadTest;
  }
}

const projectId = crypto.randomUUID();
const rootId = crypto.randomUUID();
const mainId = crypto.randomUUID();
const main = String.raw`\documentclass{article}
\usepackage{graphicx}
\begin{document}
Uploaded binary without reload: \includegraphics[width=1cm]{image.png}
\end{document}`;
const project: ProjectDetails = {
  id: projectId,
  ownerId: "upload-test",
  organizationId: null,
  name: "Binary upload regression",
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
  organizationRole: null,
  engine: null,
  mainFile: null,
  engineConfigKey: null,
  role: "editor",
  canWrite: true,
  canComment: true,
  nodes: [
    { id: rootId, projectId, parentId: null, name: "root", kind: "folder" },
    { id: mainId, projectId, parentId: rootId, name: "main.tex", kind: "text" },
  ],
  sourceContents: { [mainId]: main },
  commentsVersion: "0:0",
  gitVersion: "",
  gitBranch: null,
  initialBuild: null,
  initialConfig: undefined,
  opened: undefined,
  assistantAvailable: false,
  sourceVersions: { [mainId]: { objectKey: null, updatedAt: 0 } },
};
const documents = new Map<string, Y.Doc>();
const sourceObjects = new Map<string, Uint8Array>();
const mainDoc = new Y.Doc();
mainDoc.getText("source").insert(0, main);
documents.set(mainId, mainDoc);
const submissions: unknown[] = [];
// The project as the compiler read it from Postgres and MinIO.
let compiled: Files | null = null;
let failUpload = true;
let failCompile = true;
let pdf: Blob | null = null;
let jobId = "";
const subscribers = new Set<{ send(data: string): unknown }>();
function snapshot() {
  const build = jobId ? { id: jobId, revision: 1, status: "succeeded" } : null;
  return {
    revision: jobId ? 1 : 0,
    current: build,
    latestBuild: build,
    stale: false,
    artifacts: pdf
      ? {
          id: jobId,
          revision: 1,
          digest: "upload-test",
          builtAt: new Date().toISOString(),
          builtBy: "upload-test",
          engine: "pdflatex",
          pdf: "output.pdf",
          files: [{ path: "output.pdf", key: jobId, sizeBytes: pdf.size }],
        }
      : null,
  };
}
function event() {
  return JSON.stringify(snapshot());
}

// The network boundary is a fixture; React, upload, collection, collaboration
// client, workspace, compile request, the compiler with TeX Live, and PDF.js
// all run for real.
// What the room does on Cmd+S: build the project as saved.
async function compileProject(message: CompileMessage): Promise<CompileReply> {
  submissions.push({ mainFile: message.mainFile });
  if (failCompile) {
    failCompile = false;
    return {
      type: "compile-failed",
      id: message.id,
      status: 503,
      error: "Compiler unavailable",
    };
  }
  // Saves the project as acknowledged, so the compiler reads only what the
  // workspace saved.
  const files: Files = {};
  const paths = projectNodePaths(project.nodes);
  for (const node of project.nodes) {
    const path = paths.get(node.id);
    if (node.kind === "folder" || !path) continue;
    const hash = sourceHashFromKey(project.sourceVersions[node.id]?.objectKey);
    const bytes = hash ? sourceObjects.get(hash) : undefined;
    assert(hash === null || bytes, `${path} names an unsaved object`);
    files[path] =
      node.kind === "text"
        ? new TextDecoder().decode(bytes)
        : new Uint8Array(bytes ?? []);
  }
  if (compiled) await removeProject(projectId);
  await saveProject({ projectId, files, mainFile: message.mainFile });
  compiled = files;
  jobId = message.id;
  const output = await compileOnCompiler(projectId, {
    mainFile: message.mainFile,
  });
  assert(output.pdf, output.result.error);
  pdf = new Blob([output.pdf]);
  for (const subscriber of subscribers) subscriber.send(event());
  return { type: "compiled", id: message.id, revision: 1 };
}
const backend = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 120,
  websocket: {
    data: { nodeId: "", events: false, multiplex: false },
    open(socket) {
      if (!socket.data.events) return;
      subscribers.add(socket);
      socket.send(event());
    },
    close(socket) {
      subscribers.delete(socket);
    },
    async message(socket, raw) {
      if (raw === "ping") {
        socket.send("pong");
        return;
      }
      if (socket.data.multiplex) {
        const compile = decodeCompileMessage(raw);
        if (compile) {
          socket.send(encodeCompileReply(await compileProject(compile)));
          return;
        }
        const message = decodeMultiplexClientMessage(raw);
        if (message.type === "close") return;
        const { nodeId } = message;
        const doc = documents.get(nodeId);
        assert(doc);
        if (message.type === "sync")
          socket.send(
            encodeMultiplexServerMessage({
              type: "sync",
              nodeId,
              update: Y.encodeStateAsUpdate(doc),
              vector: Y.encodeStateVector(doc),
              dirty: true,
              objectKey: null,
              canWrite: true,
              user: { name: "Upload test", color: "#123456" },
            }),
          );
        if (message.type === "update") Y.applyUpdate(doc, message.update);
        if (message.type === "save") {
          const value = doc.getText("source").toString();
          const bytes = new TextEncoder().encode(value);
          const hash = await hashSource(bytes);
          sourceObjects.set(hash, bytes);
          project.sourceVersions[nodeId] = {
            objectKey: `projects/${projectId}/sources/${hash}`,
            updatedAt: Date.now(),
          };
          socket.send(
            encodeMultiplexServerMessage({
              type: "saved",
              nodeId,
              id: message.id,
              value,
              objectKey: `projects/${projectId}/sources/${hash}`,
              updatedAt: Date.now(),
            }),
          );
        }
        return;
      }
      const message = decodeClientMessage(raw);
      const doc = documents.get(socket.data.nodeId);
      assert(doc);
      if (message.type === "sync")
        socket.send(
          encodeServerMessage({
            type: "sync",
            update: Y.encodeStateAsUpdate(doc),
            vector: Y.encodeStateVector(doc),
            dirty: true,
            objectKey: null,
            canWrite: true,
            user: { name: "Upload test", color: "#123456" },
          }),
        );
      if (message.type === "update") Y.applyUpdate(doc, message.update);
      if (message.type === "save") {
        const value = doc.getText("source").toString();
        const bytes = new TextEncoder().encode(value);
        const hash = await hashSource(bytes);
        sourceObjects.set(hash, bytes);
        project.sourceVersions[socket.data.nodeId] = {
          objectKey: `projects/${projectId}/sources/${hash}`,
          updatedAt: Date.now(),
        };
        socket.send(
          JSON.stringify({
            type: "saved",
            id: message.id,
            value,
            objectKey: `projects/${projectId}/sources/${hash}`,
            updatedAt: Date.now(),
          }),
        );
      }
    },
  },
  async fetch(request, server) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/collaboration/")) {
      const multiplex =
        url.searchParams.get(protocolSearchParam) ===
        multiplexCollaborationProtocol;
      if (
        server.upgrade(request, {
          data: {
            nodeId: multiplex ? "" : (url.pathname.split("/").at(-1) ?? ""),
            events: false,
            multiplex,
          },
        })
      )
        return;
      return new Response(null, { status: 400 });
    }
    if (url.pathname === "/fixture/project") return Response.json(project);
    if (url.pathname === `/api/projects/${projectId}/metadata`)
      return Response.json(project);
    if (url.pathname === "/fixture/rename") {
      const data = v.parse(renameNodeSchema, await request.json());
      renamedProjectNodes(project.nodes, data.nodeId, data.name, data.parentId);
      const node = project.nodes.find((node) => node.id === data.nodeId);
      assert(node);
      node.name = data.name;
      node.parentId = data.parentId;
      return new Response(null, { status: 204 });
    }
    if (url.pathname === "/fixture/nodes") {
      const input = v.parse(createNodeSchema, await request.json());
      if (failUpload) {
        failUpload = false;
        return new Response("Upload unavailable", { status: 503 });
      }
      const bytes = decodeSource(input.content ?? "");
      const hash = await hashSource(bytes);
      sourceObjects.set(hash, bytes);
      if (input.kind === "text") {
        const doc = new Y.Doc();
        doc.getText("source").insert(0, new TextDecoder().decode(bytes));
        documents.set(input.id, doc);
      }
      const sourceVersion = {
        objectKey:
          input.content === undefined
            ? null
            : `projects/${projectId}/sources/${hash}`,
        updatedAt: Date.now(),
      };
      project.nodes.push(input);
      if (input.kind !== "folder")
        project.sourceVersions[input.id] = sourceVersion;
      return Response.json({ ...input, sourceVersion });
    }

    if (url.pathname.startsWith(`/api/sources/${projectId}/`)) {
      const version =
        project.sourceVersions[url.pathname.split("/").at(-1) ?? ""];
      const hash = version?.objectKey?.split("/").at(-1);
      const bytes = hash ? sourceObjects.get(hash) : undefined;
      return bytes
        ? new Response(new Uint8Array(bytes))
        : new Response(null, { status: 404 });
    }
    if (url.searchParams.has("events")) {
      return server.upgrade(request, {
        data: { nodeId: "", events: true, multiplex: false },
      })
        ? undefined
        : new Response(null, { status: 426 });
    }
    if (request.method === "PATCH") return new Response(null, { status: 204 });
    if (url.searchParams.has("changed") || url.searchParams.has("prewarm"))
      return new Response(null, { status: 204 });
    if (url.searchParams.has("file"))
      return new Response(pdf, {
        headers: { "Content-Type": "application/pdf" },
      });
    if (url.searchParams.get("preview") === "pdf")
      return new Response(null, { status: 404 });
    if (url.searchParams.get("artifact") === "pdf")
      return new Response(pdf, {
        headers: { "Content-Type": "application/pdf" },
      });
    if (url.searchParams.has("job"))
      return Response.json({
        id: jobId,
        revision: 1,
        status: "succeeded",
        artifactUrl: "/api/output.pdf",
        log: "",
      });
    if (url.pathname === "/api/output.pdf")
      return new Response(pdf, {
        headers: { "Content-Type": "application/pdf" },
      });
    return new Response(null, { status: 404 });
  },
});
const vite = await createWorkspaceServer({ backend: backend.url });
const browser = await chromium.launch({ headless: true });
try {
  await vite.listen();
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  page.setDefaultTimeout(30_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(error.message);
    console.error(error);
  });
  let navigations = 0;
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) navigations++;
  });
  await page.goto(vite.resolvedUrls?.local[0] ?? "");
  async function fileMenu(item: string) {
    await page
      .locator('[data-slot="menubar-trigger"]')
      .filter({ hasText: /^File$/ })
      .click();
    await page.getByRole("menuitem", { name: item, exact: true }).focus();
    await page.keyboard.press("Enter");
  }
  console.info("Checking workspace initialization");
  await page
    .locator('.cm-content[contenteditable="true"]')
    .waitFor()
    .catch(async (error: unknown) => {
      console.error(await page.locator("body").innerText());
      throw error;
    });
  console.info("Checking source name validation before any upload is stored");
  await fileMenu("New file");
  await page.getByLabel("File name", { exact: true }).fill("chapter:1.tex");
  await page.getByRole("button", { name: "Create file", exact: true }).click();
  await page.getByRole("alert").filter({ hasText: "colons" }).waitFor();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  for (const name of ["chapter:1.tex", "a".repeat(241), "é".repeat(121)]) {
    await page.getByLabel("Upload project source").setInputFiles({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from("not stored"),
    });
    await page
      .getByRole("alert")
      .filter({ hasText: name.includes(":") ? "colons" : "240 UTF-8 bytes" })
      .waitFor();
    assert.equal(project.nodes.length, 2);
    assert.equal(sourceObjects.size, 0);
  }
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Missing canvas context");
    context.fillStyle = "#1357ac";
    context.fillRect(0, 0, 32, 32);
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  });
  const image = {
    name: "image.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  };
  await page.getByLabel("Upload project source").setInputFiles(image);
  console.info("Checking failed upload rollback");
  await page
    .getByRole("alert")
    .filter({ hasText: "Upload unavailable" })
    .waitFor();
  assert.equal(
    await page.evaluate(() =>
      window.uploadTest.nodes().some((node) => node.name === "image.png"),
    ),
    false,
    "Failed upload must roll back",
  );
  assert.deepEqual(
    await page.evaluate(() => Object.keys(window.uploadTest.versions())),
    [mainId],
    "Failed upload must not leave a source version",
  );
  await page.getByLabel("Upload project source").setInputFiles(image);
  console.info("Checking binary upload acknowledgment");
  await page.getByRole("img", { name: "image.png", exact: true }).waitFor();
  const unopened = await page.evaluate(
    ({ rootId, png }) =>
      window.uploadTest.create({
        parentId: rootId,
        name: "unopened.png",
        kind: "binary",
        content: png,
      }),
    { rootId, png },
  );
  assert.equal(
    await page.getByRole("tab", { name: "unopened.png" }).count(),
    0,
  );
  assert.equal(
    (await page.evaluate(() => Object.keys(window.uploadTest.versions())))
      .length,
    3,
    "Both opened and unopened uploads retain their acknowledged version",
  );
  assert.deepEqual(
    await page.evaluate(() =>
      Object.keys(window.uploadTest.snapshotVersions()),
    ),
    [mainId],
    "Store changes must not mutate the route snapshot",
  );
  assert.match(
    await page.evaluate(async (id) => {
      try {
        await window.uploadTest.remove(id);
        return "Unexpected success";
      } catch (error) {
        return String(error);
      }
    }, unopened.id),
    /Delete unavailable/,
  );
  assert.equal(
    await page.evaluate(
      (id) => window.uploadTest.nodes().some((node) => node.id === id),
      unopened.id,
    ),
    true,
    "Failed deletion must roll back",
  );
  assert.match(
    await page.evaluate(async (id) => {
      try {
        await window.uploadTest.remove(id);
        return "Unexpected success";
      } catch (error) {
        return String(error);
      }
    }, mainId),
    /Delete unavailable/,
  );
  assert.equal(
    await page
      .getByText(
        "This file was deleted. Your local text is still available to copy.",
      )
      .count(),
    0,
    "Rejected optimistic deletion must leave the collaborative editor connected",
  );
  await page.getByRole("button", { name: /^Compile status:/ }).click();
  console.info("Checking compile submission");
  const compileToast = page
    .locator('[data-slot="toast"]')
    .filter({ hasText: /compiler/i });
  await compileToast.waitFor();
  assert.deepEqual(
    submissions,
    [{ mainFile: "main.tex" }],
    "The compile request names only the main file",
  );
  assert.equal(
    await compileToast.locator('[data-slot="toast-description"]').innerText(),
    "Compiler unavailable",
  );
  await compileToast.locator('[data-slot="toast-close"]').click();
  await page.getByRole("button", { name: /^Compile status:/ }).click();
  await page.getByRole("treeitem", { name: "out", exact: true }).click();
  await page.getByRole("treeitem", { name: "output.pdf", exact: true }).click();
  await page
    .locator(".react-pdf__Page__canvas")
    .waitFor()
    .catch(async (error: unknown) => {
      console.error(await page.locator("body").innerText());
      throw error;
    });
  await page
    .locator(".react-pdf__Page__textContent")
    .getByText(/Uploaded binary without reload/)
    .waitFor();
  assert.equal(submissions.length, 2);
  assert.deepEqual(
    submissions[1],
    submissions[0],
    "Rejected compile must be retried with the same request",
  );
  assert.deepEqual(Object.keys(compiled ?? {}).sort(), [
    "image.png",
    "main.tex",
    "unopened.png",
  ]);
  assert.deepEqual(
    compiled?.["image.png"],
    new Uint8Array(image.buffer),
    "The compiler reads the acknowledged upload",
  );
  assert.equal(compiled?.["main.tex"], main, "The compiler reads saved text");
  const created = await page.evaluate(async (rootId) => {
    const text = await window.uploadTest.create({
      parentId: rootId,
      name: "notes.txt",
      kind: "text",
      content: btoa("acknowledged text"),
    });
    const empty = await window.uploadTest.create({
      parentId: rootId,
      name: "empty.tex",
      kind: "text",
    });
    const folder = await window.uploadTest.create({
      parentId: rootId,
      name: "figures",
      kind: "folder",
    });
    return {
      text,
      empty,
      folder,
      versions: window.uploadTest.versions(),
      contents: window.uploadTest.textSources(),
    };
  }, rootId);
  assert(created.versions[created.text.id]?.objectKey);
  assert.deepEqual(created.versions[created.empty.id]?.objectKey, null);
  assert.equal(created.contents[created.text.id], "acknowledged text");
  assert.equal(created.contents[created.empty.id], "");
  assert.equal(created.versions[created.folder.id], undefined);
  assert.equal(
    navigations,
    1,
    "Upload through PDF must not navigate or reload",
  );
  console.info("Checking drag and drop in the file tree");
  const tree = page.getByRole("tree", { name: "Project files" });
  const treeItem = (name: string) =>
    tree.getByRole("treeitem", { name, exact: true });
  async function waitForNode(name: string, parentId: string) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (
        project.nodes.some(
          (node) => node.name === name && node.parentId === parentId,
        )
      )
        return;
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    assert.fail(`${name} was not stored in ${parentId}`);
  }
  await treeItem("notes.txt").dragTo(treeItem("figures"));
  await waitForNode("notes.txt", created.folder.id);
  await treeItem("main.tex").dragTo(treeItem("out"));
  assert.equal(
    project.nodes.find((node) => node.id === mainId)?.parentId,
    rootId,
    "out/ must not accept moves",
  );
  await page.evaluate(
    (parentId) =>
      window.uploadTest.create({ parentId, name: "empty.tex", kind: "text" }),
    created.folder.id,
  );
  await page.evaluate(() => window.uploadTest.refresh());
  // Folders sort first, so the root copy is the last one in the tree.
  await treeItem("empty.tex").nth(1).waitFor();
  await treeItem("empty.tex").last().dragTo(treeItem("figures"));
  const moveToast = page
    .locator('[data-slot="toast"]')
    .filter({ hasText: "already exists" });
  await moveToast.waitFor();
  await moveToast.locator('[data-slot="toast-close"]').click();
  await moveToast.waitFor({ state: "detached" });
  async function dropFiles(
    target: string,
    files: Array<{ name: string; size?: number }>,
  ) {
    const dataTransfer = await page.evaluateHandle((files) => {
      const data = new DataTransfer();
      for (const { name, size } of files)
        data.items.add(
          new File([size ? new Uint8Array(size) : `dropped ${name}`], name, {
            type: "text/plain",
          }),
        );
      return data;
    }, files);
    await treeItem(target).dispatchEvent("dragover", { dataTransfer });
    await treeItem(target).dispatchEvent("drop", { dataTransfer });
  }
  await dropFiles("figures", [{ name: "dropped.txt" }]);
  await waitForNode("dropped.txt", created.folder.id);
  await page.getByRole("tab", { name: "dropped.txt", exact: true }).waitFor();
  await dropFiles("figures", [
    { name: "small.txt" },
    { name: "huge.txt", size: 10 * 1024 * 1024 + 1 },
  ]);
  await page
    .getByRole("dialog", { name: "Upload failed" })
    .getByRole("alert")
    .filter({ hasText: "huge.txt exceeds 10 MiB" })
    .waitFor();
  assert(
    !project.nodes.some((node) => node.name === "small.txt"),
    "A rejected drop must not store any file",
  );
  await page.keyboard.press("Escape");
  await page
    .getByRole("dialog", { name: "Upload failed" })
    .waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  console.info(
    "Binary upload failure → retry → compile failure → retry → the saved project compiled on the real compiler, PDF rendered without navigation; the compile request names only the main file.",
  );
} finally {
  await browser.close();
  await vite.close();
  await backend.stop(true);
  for (const doc of documents.values()) doc.destroy();
  if (compiled) await removeProject(projectId);
}
