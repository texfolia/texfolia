import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  mock,
  spyOn,
  test,
} from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import {
  CopyObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { eq, inArray } from "drizzle-orm";
import webHttp from "isomorphic-git/http/web";

import { projectRoomName } from "../collaboration/doc";
import type { ProjectCollaboration } from "../collaboration/room";
import { createDb, type Db } from "../db/index";
import {
  aiThread,
  member,
  objectGarbage,
  organization,
  project,
  projectJob,
  projectNode,
  user,
} from "../db/schema";
import { DATABASE_URL, runDbTests } from "../db/testing";

// The Workers runtime, S3 and GitHub are outside this process. The rooms, Git,
// and the database are real.

const objects = new Map<string, Uint8Array>();
/** Runs before a request reaches storage, to act in the middle of a step. */
let beforeRequest: ((command: unknown) => unknown) | null = null;
const s3 = Object.assign(new S3Client({ region: "none" }), {
  async send(command: unknown) {
    await beforeRequest?.(command);
    if (command instanceof PutObjectCommand) {
      const { Key, Body } = command.input;
      objects.set(Key!, Buffer.from(Body as string | Uint8Array));
      return {};
    }
    if (command instanceof CopyObjectCommand) {
      const { CopySource, Key } = command.input;
      objects.set(Key!, objects.get(CopySource!.replace("sources/", ""))!);
      return {};
    }
    if (command instanceof GetObjectCommand) {
      const stored = objects.get(command.input.Key!);
      if (!stored) throw new NoSuchKey({ message: "gone", $metadata: {} });
      return {
        ETag: String(Bun.hash(stored)),
        Body: {
          transformToString: async () => new TextDecoder().decode(stored),
          transformToByteArray: async () => stored,
        },
      };
    }
    if (command instanceof HeadObjectCommand) {
      const stored = objects.get(command.input.Key!);
      if (!stored) throw new NotFound({ message: "gone", $metadata: {} });
      return { ETag: String(Bun.hash(stored)) };
    }
    if (command instanceof ListObjectsV2Command) {
      const { Prefix, Bucket } = command.input;
      if (Bucket !== "sources") return {};
      return {
        Contents: [...objects.keys()].flatMap((Key) =>
          Key.startsWith(Prefix!) ? [{ Key }] : [],
        ),
      };
    }
    if (command instanceof DeleteObjectsCommand) {
      for (const { Key } of command.input.Delete!.Objects!)
        objects.delete(Key!);
      return {};
    }
    throw new Error("Unexpected storage request");
  },
});

void mock.module("../storage", () => ({ createS3Client: () => s3 }));
void mock.module("cloudflare:workers", () => ({
  env: { DATABASE_URL, SOURCES_BUCKET: "sources", ARTIFACTS_BUCKET: "builds" },
  exports: {},
}));

void mock.module("@tanstack/react-start/server", () => ({
  getCookie: () => undefined,
}));

const rooms = new Map<string, Promise<ProjectCollaboration>>();
function openRoom(name: string) {
  const room = rooms.get(name) ?? startRoom(name);
  rooms.set(name, room);
  return room;
}
void mock.module("partyserver", () => ({
  Server: class {
    name = "";
    constructor(readonly ctx: unknown) {}
    getConnections() {
      return [];
    }
    broadcast() {}
  },
  getServerByName: (_namespace: unknown, name: string) => openRoom(name),
}));

let remote = "";
/** Runs before a request reaches the Git remote. */
let beforeRemote: (() => Promise<unknown>) | null = null;
// Mocking the module also replaces what this file imported from it.
const { request } = webHttp;
void mock.module("isomorphic-git/http/web", () => ({
  default: {
    request: async (options: Parameters<typeof request>[0]) => {
      await beforeRemote?.();
      return request({
        ...options,
        url: options.url.replace("https://github.com", remote),
      });
    },
  },
}));

const { ProjectCollaboration: Room } = await import("../collaboration/room");
const { checkpointDrafts, readDocument, resolveDraftConflict } =
  await import("../collaboration");
const { listChanges, recordChange, revertChanges } =
  await import("../agent/changes");
const { deleteOldBuilds, KEPT_BUILDS, latestBuilds } =
  await import("../compile");
const { cloneRemoteIntoProject, runGitOperation } = await import("../git");
const { gitBundleObjectKey } = await import("../git/bundle");
const { BUILD_LOST_AFTER_MS, collectGarbage, withProjectObjects } =
  await import("./garbage");
const { listUserProjects } = await import("./access");
const { exportProject, readArchive } = await import("./archive");
const {
  createProjectWithFiles,
  duplicateProject,
  permanentlyDeleteProject,
  renameProject,
  restoreProject,
  setProjectTags,
  trashProject,
} = await import("./lifecycle");
const { projectTools } = await import("./tools");
const {
  addProjectFiles,
  createProjectNode,
  deleteProjectNode,
  findTextNodes,
  listProjectNodes,
  MissingSourceObject,
  renameOrMoveProjectNode,
} = await import("./tree");
const { Route: SourceRoute } =
  await import("../../../routes/api/sources.$projectId.$nodeId");

async function startRoom(name: string) {
  const stored = new Map<string, unknown>();
  const storage = {
    async get(key: string | string[]) {
      return typeof key === "string"
        ? stored.get(key)
        : new Map(key.map((item) => [item, stored.get(item)]));
    },
    async put(key: string | Record<string, unknown>, value?: unknown) {
      const entries = typeof key === "string" ? { [key]: value } : key;
      for (const [item, content] of Object.entries(entries))
        stored.set(item, structuredClone(content));
    },
    async delete(keys: string | string[]) {
      return [keys].flat().filter((key) => stored.delete(key)).length > 0;
    },
    async list({ prefix }: { prefix: string }) {
      return new Map([...stored].filter(([key]) => key.startsWith(prefix)));
    },
    deleteAll: async () => stored.clear(),
    transaction: (run: (tx: unknown) => Promise<void>) => run(storage),
  };
  const room = new Room(
    { storage, exports: {} } as unknown as DurableObjectState,
    {} as Cloudflare.Env,
  );
  Object.assign(room, { name });
  await room.onStart();
  return room;
}

/** Types into the live document, as a message from an editor does. */
async function type(projectId: string, nodeId: string, find: string, to = "") {
  const room = await openRoom(`${projectId}:${nodeId}`);
  const text = room.document.getText("content");
  const at = text.toString().indexOf(find);
  if (at === -1) throw new Error(`The document has no ${find}`);
  room.document.transact(() => {
    text.delete(at, find.length);
    text.insert(at, to);
  });
}

const git = async (cwd: string, ...args: string[]) =>
  (
    await promisify(execFile)(
      "git",
      ["-c", "user.name=Remote", "-c", "user.email=r@example.com", ...args],
      { cwd },
    )
  ).stdout;

/** Serves the repositories in a directory with Git's own HTTP backend. */
function serveGit(root: string) {
  return Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const backend = Bun.spawn(["git", "http-backend"], {
        env: {
          ...process.env,
          GIT_PROJECT_ROOT: root,
          GIT_HTTP_EXPORT_ALL: "1",
          REQUEST_METHOD: request.method,
          PATH_INFO: url.pathname,
          QUERY_STRING: url.search.slice(1),
          CONTENT_TYPE: request.headers.get("Content-Type") ?? "",
        },
        stdin: await request.blob(),
      });
      const output = Buffer.from(await new Response(backend.stdout).bytes());
      const end = output.indexOf("\r\n\r\n");
      const headers = new Headers(
        output
          .subarray(0, end)
          .toString()
          .split("\r\n")
          .map((line) => line.split(": ") as [string, string]),
      );
      return new Response(output.subarray(end + 4), {
        status: Number.parseInt(headers.get("Status") ?? "200"),
        headers,
      });
    },
  });
}

describe.skipIf(!runDbTests)("project storage", () => {
  let db: Db;
  let services: Parameters<typeof runGitOperation>[0];
  const userId = `storage-${crypto.randomUUID()}`;
  const organizationId = `storage-${crypto.randomUUID()}`;

  beforeAll(async () => {
    db = await createDb(DATABASE_URL);
    // Nobody here connected a GitHub account, so authentication is not used.
    services = { db, s3, auth: null as never };
    const now = new Date();
    await db.insert(user).values({
      id: userId,
      name: "Storage user",
      email: `${userId}@example.com`,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(organization).values({
      id: organizationId,
      name: "Storage test",
      slug: organizationId,
      createdAt: now,
    });
    await db.insert(member).values({
      id: crypto.randomUUID(),
      organizationId,
      userId,
      role: "owner",
      createdAt: now,
    });
  });

  afterEach(() => {
    beforeRequest = null;
    beforeRemote = null;
  });

  afterAll(async () => {
    await db
      .delete(objectGarbage)
      .where(eq(objectGarbage.organizationId, organizationId));
    await db.delete(organization).where(eq(organization.id, organizationId));
    await db.delete(user).where(eq(user.id, userId));
    await db.$client.end();
  });

  const create = async (content: string) => {
    const { id } = await createProjectWithFiles(db, s3, {
      organizationId,
      name: `Stored ${crypto.randomUUID()}`,
      files: [{ path: "main.tex", content }],
    });
    return { id, node: await main(id) };
  };
  const main = async (projectId: string) =>
    (await listProjectNodes(db, projectId)).find(
      ({ path }) => path === "main.tex",
    )!;
  const queued = async (projectId: string) =>
    db
      .select()
      .from(objectGarbage)
      .where(eq(objectGarbage.projectId, projectId));
  /** Opens the live document and stores one change to it. */
  const save = async (
    { id, node }: Awaited<ReturnType<typeof create>>,
    find: string,
    to: string,
  ) => {
    const room = await openRoom(`${id}:${node.id}`);
    await room.read();
    await type(id, node.id, find, to);
    expect(await room.checkpoint()).toEqual({ ok: true });
    return (await main(id)).objectKey!;
  };

  test("a project name that is taken is refused, and named", async () => {
    const name = `Taken, twice (${crypto.randomUUID()})`;
    const start = () =>
      createProjectWithFiles(db, s3, { organizationId, name, files: [] });
    const taken = {
      status: 409,
      message: `There is already a project named “${name}”.`,
    };
    const { id } = await start();
    await expect(start()).rejects.toMatchObject(taken);
    const other = await create("Other");
    await expect(
      renameProject(db, other.id, userId, name),
    ).rejects.toMatchObject(taken);

    await trashProject(db, id, userId);
    await start();
    await expect(restoreProject(db, id, userId)).rejects.toMatchObject(taken);
  });

  test("people who have a project open hear of its new name", async () => {
    const { id } = await create("Open");
    const broadcast = spyOn(await openRoom(projectRoomName(id)), "broadcast");
    await renameProject(db, id, userId, `Renamed ${crypto.randomUUID()}`);
    expect(broadcast.mock.calls).toEqual([["project-changed"]]);
  });

  test("a project gets the tags given, and loses the rest", async () => {
    const { id } = await create("Tagged");
    const { id: otherId } = await create("Tagged too");
    const tagsOf = async (projectId: string) =>
      (await listUserProjects(db, userId))
        .find((listed) => listed.id === projectId)
        ?.tags.map(({ name }) => name);
    await setProjectTags(db, otherId, userId, ["Draft", "Thesis"]);

    const countQueries = async (names: string[]) => {
      const query = spyOn(db.$client, "query");
      await setProjectTags(db, id, userId, names);
      const { length } = query.mock.calls;
      query.mockRestore();
      return length;
    };
    const one = await countQueries(["Draft"]);
    const many = Array.from({ length: 20 }, (_, i) => `Tag ${10 + i}`);
    expect(await countQueries(many)).toBe(one);
    expect(await tagsOf(id)).toEqual(many);

    await setProjectTags(db, id, userId, [" Thesis ", "Thesis", ""]);
    expect(await tagsOf(id)).toEqual(["Thesis"]);
    await setProjectTags(db, id, userId, []);
    expect(await tagsOf(id)).toEqual([]);
    expect(await tagsOf(otherId)).toEqual(["Draft", "Thesis"]);
  });

  test("an import takes as many queries for many files as for few", async () => {
    const queries = async (count: number) => {
      const query = spyOn(db.$client, "query");
      const { id } = await createProjectWithFiles(db, s3, {
        organizationId,
        name: `Import ${crypto.randomUUID()}`,
        files: Array.from({ length: count }, (_, i) => ({
          path: `chapters/${i % 7}/${i}.tex`,
          content: `File ${i}`,
        })),
      });
      const { length } = query.mock.calls;
      query.mockRestore();
      const nodes = await listProjectNodes(db, id);
      expect(nodes.filter(({ kind }) => kind === "text")).toHaveLength(count);
      return length;
    };
    const few = await queries(2);
    expect(await queries(600)).toBe(few);
    expect(few).toBeLessThan(20);
  });

  /** Runs `act` before the import's first file is uploaded. */
  const whileUploading = (act: (projectId: string) => Promise<unknown>) => {
    beforeRequest = async (command) => {
      if (!(command instanceof PutObjectCommand)) return;
      beforeRequest = null;
      await act(command.input.Key!.split("/")[1]!);
    };
    return createProjectWithFiles(db, s3, {
      organizationId,
      name: crypto.randomUUID(),
      files: [
        { path: "main.tex", content: "Main" },
        { path: "other.tex", content: "Other" },
      ],
    });
  };
  const stored = (projectId: string) =>
    [...objects.keys()].filter((key) => key.includes(projectId));
  const expire = (projectId: string) =>
    db
      .update(objectGarbage)
      .set({ deleteAfter: new Date(0) })
      .where(eq(objectGarbage.projectId, projectId));

  test("files are not collected while they are imported", async () => {
    const collect = async (projectId: string) => {
      await collectGarbage(db, s3, projectId);
      expect(await queued(projectId)).toHaveLength(1);
    };
    const { id } = await whileUploading(collect);
    expect(await queued(id)).toEqual([]);
    await collectGarbage(db, s3, id);
    expect(stored(id)).toHaveLength(2);
  });

  test("files of an import that failed are collected", async () => {
    let id = "";
    const failing = whileUploading(async (projectId) => {
      id = projectId;
      throw new Error("Storage is down");
    });
    await expect(failing).rejects.toThrow("Storage is down");
    objects.set(`projects/${id}/sources/late`, new Uint8Array());
    await expire(id);
    await collectGarbage(db, s3, id);
    expect(stored(id)).toEqual([]);
    expect(await queued(id)).toEqual([]);
  });

  test("an import is refused when its files were collected", async () => {
    let id = "";
    const slow = whileUploading(async (projectId) => {
      id = projectId;
      await expire(id);
      await collectGarbage(db, s3, id);
    });
    await expect(slow).rejects.toMatchObject({ status: 409 });
    expect(await listProjectNodes(db, id)).toEqual([]);
  });

  test("files are uploaded all together, or not at all", async () => {
    const { id } = await create("Text");
    const folderId = await createProjectNode(db, s3, id, {
      name: "sections",
      kind: "folder",
    });
    const paths = async () =>
      (await listProjectNodes(db, id)).map(({ path }) => path);
    const upload = (...names: string[]) =>
      addProjectFiles(
        db,
        s3,
        id,
        names.map((path) => ({ path, content: path })),
        { parentId: folderId },
      );
    await upload("one.tex", "nested/two.tex");
    const before = await paths();
    expect(before).toEqual([
      "sections",
      "sections/nested",
      "main.tex",
      "sections/nested/two.tex",
      "sections/one.tex",
    ]);
    await expect(upload("three.tex", "one.tex")).rejects.toMatchObject({
      status: 409,
    });
    expect(await paths()).toEqual(before);
  });

  test("a file that no build could hold is refused, unless Git has it", async () => {
    const content = new Uint8Array(10 * 1024 * 1024);
    const { id } = await create("Text");
    const files = [{ path: "figures/scan.png", content }];
    const refusal = {
      status: 413,
      message:
        "“figures/scan.png” is too large. A project must be smaller than 10 MiB to compile.",
    };
    await expect(addProjectFiles(db, s3, id, files)).rejects.toMatchObject(
      refusal,
    );
    await expect(
      createProjectWithFiles(db, s3, { organizationId, name: "Big", files }),
    ).rejects.toMatchObject(refusal);
    await addProjectFiles(db, s3, id, [
      { path: "fits.png", content: content.subarray(1) },
    ]);

    await addProjectFiles(db, s3, id, files, { fromGit: true });
    const copy = await duplicateProject(db, s3, id, userId, organizationId);
    expect(
      (await listProjectNodes(db, copy.id)).map(({ sizeBytes }) => sizeBytes),
    ).toContain(content.length);
  });

  test("a file uploaded again is not collected with the deleted one", async () => {
    const { id, node } = await create("Same");
    // A reader keeps the deleted file's object in the queue.
    await withProjectObjects(db, id, () => deleteProjectNode(db, id, node.id));
    beforeRequest = async (command) => {
      if (!(command instanceof PutObjectCommand)) return;
      beforeRequest = null;
      objects.set(command.input.Key!, Buffer.from("Same"));
      await collectGarbage(db, s3, id);
      expect(objects.has(node.objectKey!)).toBe(true);
    };
    await addProjectFiles(db, s3, id, [{ path: "again.tex", content: "Same" }]);
    await collectGarbage(db, s3, id);
    expect(stored(id)).toEqual([node.objectKey!]);
  });

  test("a project can be duplicated again and again", async () => {
    const { id, name } = await createProjectWithFiles(db, s3, {
      organizationId,
      name: `Copied 100%_${crypto.randomUUID()}`,
      files: [
        { path: "main.tex", content: "Text" },
        { path: "figures/plot.png", content: new Uint8Array([0]) },
        { path: "empty", kind: "folder" },
      ],
    });
    const copy = () => duplicateProject(db, s3, id, userId, organizationId);
    const outline = async (projectId: string) =>
      (await listProjectNodes(db, projectId)).map(
        ({ path, kind, sizeBytes, objectKey }) => [
          path,
          kind,
          sizeBytes,
          objectKey && Buffer.from(objects.get(objectKey)!).toString(),
        ],
      );
    const first = await copy();
    expect([first.name, (await copy()).name]).toEqual([
      `${name} (Copy)`,
      `${name} (Copy 2)`,
    ]);
    expect(await outline(first.id)).toEqual(await outline(id));
    await trashProject(db, first.id, userId);
    expect((await copy()).name).toBe(`${name} (Copy)`);
    expect((await copy()).name).toBe(`${name} (Copy 3)`);
  });

  test("a file name that is taken is refused, and named", async () => {
    const taken = {
      status: 409,
      message: "There is already a file or folder named “Main.TEX” here.",
    };
    const { id } = await create("Text");
    await expect(
      createProjectNode(db, s3, id, { name: "Main.TEX" }),
    ).rejects.toMatchObject(taken);
    const nodeId = await createProjectNode(db, s3, id, { name: "other.tex" });
    await expect(
      renameOrMoveProjectNode(db, id, { nodeId, name: "Main.TEX" }),
    ).rejects.toMatchObject(taken);
    await expect(
      createProjectWithFiles(db, s3, {
        organizationId,
        name: crypto.randomUUID(),
        files: [
          { path: "main.tex", content: "One" },
          { path: "Main.TEX", content: "Two" },
        ],
      }),
    ).rejects.toMatchObject({
      status: 409,
      message: expect.stringMatching(/“main.tex”/i),
    });
    const tools = projectTools({
      services,
      actor: { id: userId, name: "Agent", email: "", agent: true },
      projectId: id,
      decide: () => "allow",
    });
    for (const [name, input] of [
      ["create_file", { path: "Main.TEX", content: "" }],
      ["move_file", { path: "other.tex", newPath: "Main.TEX" }],
    ] as const) {
      const { execute } = tools.find((tool) => tool.name === name)!;
      await expect(
        (execute as (input: object) => Promise<unknown>)(input),
      ).rejects.toThrow(taken.message);
    }
  });

  test("only a project's own text files that still exist are read", async () => {
    const { id, node } = await create("Mine");
    const other = await create("Theirs");
    const folder = await createProjectNode(db, s3, id, {
      name: "chapters",
      kind: "folder",
    });
    const deleted = await createProjectNode(db, s3, id, { name: "old.tex" });
    await deleteProjectNode(db, id, deleted);
    await createProjectNode(db, s3, id, { name: "not-asked-for.tex" });

    const found = await findTextNodes(db, id, [
      node.id,
      other.node.id,
      folder,
      deleted,
    ]);
    expect(found.map((text) => text.id)).toEqual([node.id]);
    expect(await findTextNodes(db, id, [])).toEqual([]);
  });

  test("a missing object is an error, not an empty file", async () => {
    const { id, node } = await create("Text");
    objects.delete(node.objectKey!);
    await expect(readDocument(db, s3, id, node)).rejects.toThrow(
      MissingSourceObject,
    );
    await expect(
      runGitOperation(services, { projectId: id, action: "diff" }),
    ).rejects.toThrow(node.objectKey!);
  });

  test("a replaced revision is deleted, unless the text returns to it", async () => {
    const created = await create("One");
    const first = created.node.objectKey!;
    const second = await save(created, "One", "Two");
    expect(objects.has(first)).toBe(false);

    // The second revision is queued while a reader keeps it from being deleted.
    await withProjectObjects(db, created.id, async () => {
      await save(created, "Two", "Three");
      expect(objects.has(second)).toBe(true);
    });
    expect(await save(created, "Three", "Two")).toBe(second);
    await collectGarbage(db, s3, created.id);
    expect(
      [...objects.keys()].filter((key) => key.includes(created.id)),
    ).toEqual([second]);
    expect(await queued(created.id)).toEqual([]);
  });

  test("a running build keeps the revision it reads", async () => {
    const created = await create("Built");
    const building = created.node.objectKey!;
    const [job] = await db
      .insert(projectJob)
      .values({
        projectId: created.id,
        status: "running",
        sourceKeys: [building],
        sizeBytes: 0n,
      })
      .returning();
    await save(created, "Built", "Edited");
    expect(objects.has(building)).toBe(true);

    await db
      .update(projectJob)
      .set({ status: "succeeded" })
      .where(eq(projectJob.id, job!.id));
    await collectGarbage(db, s3, created.id);
    expect(objects.has(building)).toBe(false);
  });

  test("the last PDF stays through any number of failed builds", async () => {
    const { id } = await create("Rebuilt");
    expect(await latestBuilds(db, id)).toEqual({
      preview: null,
      finishedId: null,
    });
    const build = (minute: number, status: "succeeded" | "failed") => ({
      projectId: id,
      status,
      sizeBytes: 0n,
      createdAt: new Date(2026, 0, 1, 0, minute),
    });
    const jobs = await db
      .insert(projectJob)
      .values([
        { ...build(0, "succeeded"), objectKey: "main.pdf" },
        ...Array.from({ length: 12 }, (_, i) => build(i + 1, "failed")),
      ])
      .returning({ id: projectJob.id });
    expect(await latestBuilds(db, id)).toEqual({
      preview: {
        pdfUrl: `/api/pdf/${id}/${jobs[0]!.id}`,
        synctexUrl: undefined,
        outputsUrl: `/api/outputs/${id}/${jobs[0]!.id}`,
        outputs: [],
      },
      finishedId: jobs.at(-1)!.id,
    });
  });

  test("old builds are deleted, except the PDF and a build that still runs", async () => {
    const [{ id }, other] = [await create("Pruned"), await create("Kept")];
    const build = (projectId: string, minute: number) => ({
      projectId,
      status: "failed" as const,
      sizeBytes: 0n,
      createdAt: new Date(2026, 0, 1, 0, minute),
    });
    const jobs = await db
      .insert(projectJob)
      .values([
        { ...build(id, 0), status: "succeeded", objectKey: "main.pdf" },
        { ...build(id, 1), status: "running" },
        ...Array.from({ length: KEPT_BUILDS + 2 }, (_, i) => build(id, i + 2)),
        build(other.id, 0),
      ])
      .returning({ id: projectJob.id });
    await deleteOldBuilds(db);
    const left = await db
      .select({ id: projectJob.id })
      .from(projectJob)
      .where(inArray(projectJob.projectId, [id, other.id]));
    expect(left.map((job) => job.id).toSorted()).toEqual(
      jobs
        .filter((_, i) => i !== 2 && i !== 3)
        .map((job) => job.id)
        .toSorted(),
    );
  });

  test("a deleted project loses everything, including late uploads", async () => {
    const [deleted, other] = [await create("Gone"), await create("Kept")];
    await save(deleted, "Gone", "Edited");
    await permanentlyDeleteProject(db, deleted.id, userId);
    await collectGarbage(db, s3, deleted.id);
    const own = () =>
      [...objects.keys()].filter((key) => key.includes(deleted.id));
    // A build that is still running reads sources and uploads its results.
    expect(own()).toHaveLength(1);
    objects.set(`projects/${deleted.id}/late`, new Uint8Array());

    await db
      .update(objectGarbage)
      .set({ deleteAfter: new Date(Date.now() - BUILD_LOST_AFTER_MS) })
      .where(eq(objectGarbage.projectId, deleted.id));
    await collectGarbage(db, s3, deleted.id);
    expect(own()).toEqual([]);
    expect(await queued(deleted.id)).toEqual([]);
    expect(objects.has(other.node.objectKey!)).toBe(true);
  });

  test("Git reads what was just typed", async () => {
    const created = await create("Before\n");
    const { id, node } = created;
    await save(created, "Before", "Saved");
    await type(id, node.id, "Saved", "Just typed");
    // Waits for the draft to be recorded, as the editor does before it runs Git.
    await (await openRoom(`${id}:${node.id}`)).read();
    const status = await runGitOperation(services, {
      projectId: id,
      action: "status",
    });
    expect(status).toMatchObject({
      changes: [{ path: "main.tex", status: "added", unstaged: true }],
    });
    await type(id, node.id, "Just typed", "Typed again");
    const { diff } = (await runGitOperation(services, {
      projectId: id,
      action: "diff",
    })) as { diff: string };
    expect(diff).toContain("+Typed again");
    expect(diff).not.toContain("Just typed");
  });

  test("a file that did not change is not read again, but a draft is", async () => {
    const { id, node } = await create("Cached");
    const { GET } = SourceRoute.options.server!.handlers as unknown as {
      GET: (request: object) => Promise<Response>;
    };
    const get = (etag = "") =>
      GET({
        context: { db, s3, user: { id: userId } },
        params: { projectId: id, nodeId: node.id },
        request: new Request("http://localhost", {
          headers: { "If-None-Match": etag },
        }),
      });
    const first = await get();
    expect(await first.text()).toBe("Cached");
    const etag = first.headers.get("ETag")!;
    const room = await openRoom(`${id}:${node.id}`);
    await room.read();

    beforeRequest = () => {
      throw new Error("Storage was read");
    };
    expect((await get(etag)).status).toBe(304);
    expect((await get(`W/${etag}`)).status).toBe(304);

    await type(id, node.id, "Cached", "Typed");
    // Waits for the draft to be recorded.
    await room.read();
    const typed = await get(etag);
    expect(await typed.text()).toBe("Typed");
    expect((await get(typed.headers.get("ETag")!)).status).toBe(304);
  });

  test("a branch can be created before the first commit", async () => {
    const { id } = await create("One");
    const run = (
      action: Parameters<typeof runGitOperation>[1]["action"],
      more = {},
    ) => runGitOperation(services, { projectId: id, action, ...more });
    await run("createBranch", { branch: "draft" });
    expect(await run("status")).toMatchObject({ branch: "draft" });
    await run("stage", { path: "main.tex" });
    expect(await run("commit", { message: "One" })).toMatchObject({
      branch: "draft",
    });
  });

  test("a staged diff shows what the next commit would hold", async () => {
    const created = await create("One\n");
    const { id } = created;
    const run = (
      action: Parameters<typeof runGitOperation>[1]["action"],
      more = {},
    ) => runGitOperation(services, { projectId: id, action, ...more });
    await run("stage", { path: "main.tex" });
    await run("commit", { message: "One" });
    await save(created, "One", "Two");
    await run("stage", { path: "main.tex" });
    await save(created, "Two", "Three");
    const { diff } = (await run("diff", { staged: true })) as { diff: string };
    expect(diff).toContain("-One\n+Two\n");
    expect(await run("diff")).toMatchObject({
      diff: expect.stringContaining("-One\n+Three\n"),
    });
  });

  test("Git reads only the files that differ from what it has", async () => {
    const paths = Array.from({ length: 20 }, (_, i) => `chapters/${i}.tex`);
    const { id } = await createProjectWithFiles(db, s3, {
      organizationId,
      name: `Tracked ${crypto.randomUUID()}`,
      files: paths.map((path) => ({ path, content: `${path}\n` })),
    });
    /** Runs Git, and lists what it asked of storage. */
    const run = async (
      action: Parameters<typeof runGitOperation>[1]["action"],
      more = {},
    ) => {
      const sources: string[] = [];
      const uploads: string[] = [];
      beforeRequest = (command) => {
        if (command instanceof PutObjectCommand)
          uploads.push(command.input.Key!);
        if (command instanceof GetObjectCommand)
          sources.push(command.input.Key!);
      };
      const result = await runGitOperation(services, {
        projectId: id,
        action,
        ...more,
      });
      beforeRequest = null;
      return {
        result,
        sources: sources.filter((key) => key.includes("/sources/")),
        uploads,
      };
    };
    const staged = await run("stage", { paths });
    expect(staged.sources).toHaveLength(paths.length);
    expect(staged.uploads).toEqual([gitBundleObjectKey(id)]);
    expect((await run("status")).result).toMatchObject({
      changes: paths
        .toSorted()
        .map((path) => ({ path, staged: true, unstaged: false })),
    });
    await run("unstage", { paths: paths.slice(0, 2) });
    const afterUnstaging = (await run("status")).result as {
      changes: { path: string; staged: boolean }[];
    };
    expect(
      afterUnstaging.changes.flatMap(({ path, staged }) =>
        staged ? [] : [path],
      ),
    ).toEqual(paths.slice(0, 2));
    await run("stage", { paths: paths.slice(0, 2) });
    await run("commit", { message: "All" });
    expect(await run("status")).toMatchObject({
      result: { changes: [] },
      sources: [],
      uploads: [],
    });
    expect(await run("stage", { path: paths[0] })).toMatchObject({
      sources: [],
      uploads: [],
    });

    const node = (await listProjectNodes(db, id)).find(
      ({ path }) => path === paths[3],
    )!;
    await (await openRoom(`${id}:${node.id}`)).read();
    await type(id, node.id, "chapters", "edited");
    while (
      !(await listProjectNodes(db, id)).some(({ draft }) => draft === true)
    )
      await Bun.sleep(5);
    // Looking at the live text does not store it.
    expect(await run("status")).toMatchObject({
      result: { changes: [{ path: paths[3], status: "modified" }] },
      sources: [],
      uploads: [],
    });
    const { sources } = await run("stage", { path: paths[3] });
    const edited = (await listProjectNodes(db, id)).find(
      ({ path }) => path === paths[3],
    )!;
    expect(sources).toEqual([edited.objectKey!]);
    expect((await run("commit", { message: "One" })).sources).toEqual([]);
    expect((await run("status")).result).toMatchObject({ changes: [] });
  });

  test("an exported project is imported with what was just typed", async () => {
    const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0]);
    const { id } = await createProjectWithFiles(db, s3, {
      organizationId,
      name: `Exported ${crypto.randomUUID()}`,
      files: [
        { path: "main.tex", content: "Before\n" },
        { path: "figures/nested/plot.png", content: image },
        { path: "empty/folder", kind: "folder" },
      ],
    });
    const created = { id, node: await main(id) };
    await save(created, "Before", "Saved");
    await type(id, created.node.id, "Saved", "Just typed");
    while (!(await main(id)).draft) await Bun.sleep(5);

    const archive = new Uint8Array(
      await new Response(await exportProject(db, s3, id)).arrayBuffer(),
    );
    const imported = await createProjectWithFiles(db, s3, {
      organizationId,
      name: `Imported ${crypto.randomUUID()}`,
      files: readArchive("Exported.zip", archive),
    });
    const outline = async (projectId: string) =>
      (await listProjectNodes(db, projectId)).map(({ kind, path }) => [
        kind,
        path,
      ]);
    expect(await outline(imported.id)).toEqual(await outline(id));
    const nodes = await listProjectNodes(db, imported.id);
    const node = (path: string) => nodes.find((item) => item.path === path)!;
    expect(
      await readDocument(db, s3, imported.id, node("main.tex")),
    ).toMatchObject({ text: "Just typed\n" });
    expect(
      new Uint8Array(objects.get(node("figures/nested/plot.png").objectKey!)!),
    ).toEqual(image);
  });

  describe("changes an agent made", () => {
    const start = async (content: string) => {
      const created = await create(content);
      const { id } = created;
      const threadId = crypto.randomUUID();
      await db.insert(aiThread).values({ id: threadId, projectId: id, userId });
      const tools = projectTools({
        services,
        actor: { id: userId, name: "Agent", email: "", agent: true },
        projectId: id,
        decide: () => "allow",
        recordChange: (change) => recordChange(db, threadId, change),
      });
      return {
        id,
        /** Calls a tool, and returns the ID of the change it made. */
        call: async (name: string, input: object) => {
          const tool = tools.find((item) => item.name === name)!;
          const result = await (
            tool.execute as (input: object) => Promise<{ changeId?: string }>
          )(input);
          return result.changeId!;
        },
        revert: (...ids: string[]) =>
          revertChanges(services, id, threadId, ids),
        reverted: async () =>
          (await listChanges(db, threadId)).map(({ reverted }) => reverted),
        files: async () =>
          Object.fromEntries(
            await Promise.all(
              (await listProjectNodes(db, id))
                .filter(({ kind }) => kind !== "folder")
                .map(async (node) => [
                  node.path,
                  (await readDocument(db, s3, id, { ...node, draft: true }))
                    .text,
                ]),
            ),
          ) as Promise<Record<string, string>>,
        edited: (oldText: string, newText: string) => ({
          path: "main.tex",
          edits: [{ oldText, newText }],
        }),
        type: (find: string, to: string) => type(id, created.node.id, find, to),
      };
    };
    const text =
      "First line of the paper we write\n\nSecond line of the paper we write\n\nThird line of the paper we write\n";

    test("one edit is taken back, and later work elsewhere stays", async () => {
      const agent = await start(text);
      const first = await agent.call("edit_file", agent.edited("First", "1st"));
      const second = await agent.call(
        "edit_file",
        agent.edited("Second line of the paper we write\n\n", ""),
      );
      await agent.type("Third", "Someone's third");
      await agent.revert(first);
      expect(await agent.files()).toEqual({
        "main.tex":
          "First line of the paper we write\n\nSomeone's third line of the paper we write\n",
      });
      await agent.revert(first);
      // The typing is next to what the agent deleted.
      await expect(agent.revert(second)).rejects.toMatchObject({ status: 409 });
      expect((await agent.reverted()).sort()).toEqual([false, true]);
    });

    test("an edit that someone built on is not overwritten", async () => {
      const agent = await start(text);
      const change = await agent.call(
        "edit_file",
        agent.edited("Second line", "A sentence that the agent wrote."),
      );
      await agent.type("the agent wrote", "we wrote together");
      const before = await agent.files();
      await expect(agent.revert(change)).rejects.toMatchObject({
        status: 409,
        message: expect.stringContaining("main.tex was changed there since"),
      });
      expect(await agent.files()).toEqual(before);
    });

    test("a whole response is taken back in order, or not at all", async () => {
      const agent = await start(text);
      const read = async (path: string) =>
        (await agent.files())[path] as string;
      const { revision } = await readDocument(db, s3, agent.id, {
        ...(await main(agent.id)),
        draft: true,
      });
      const changes = [
        await agent.call("replace_file", {
          path: "main.tex",
          content: text.replace("First", "Uno").replace("Third", "Tres"),
          revision,
        }),
        await agent.call("edit_file", agent.edited("Uno line", "One line")),
        await agent.call("create_file", {
          path: "sections/new.tex",
          content: "New\n",
        }),
        await agent.call("edit_file", {
          path: "sections/new.tex",
          edits: [{ oldText: "New", newText: "Newer" }],
        }),
        await agent.call("move_file", {
          path: "main.tex",
          newPath: "sections/paper.tex",
        }),
        await agent.call("move_file", {
          path: "sections/paper.tex",
          newPath: "thesis.tex",
        }),
      ];
      expect(await agent.files()).toEqual({
        "sections/new.tex": "Newer\n",
        "thesis.tex": text.replace("First", "One").replace("Third", "Tres"),
      });
      const node = (await listProjectNodes(db, agent.id)).find(
        ({ path }) => path === "sections/new.tex",
      )!;
      await type(agent.id, node.id, "Newer", "Newer and ours");
      await expect(agent.revert(...changes)).rejects.toMatchObject({
        status: 409,
      });
      expect(await read("thesis.tex")).toContain("One line");

      await type(agent.id, node.id, "Newer and ours", "Newer");
      await agent.revert(...changes);
      expect(await agent.files()).toEqual({ "main.tex": text });
      expect(new Set(await agent.reverted())).toEqual(new Set([true]));
    });
  });

  describe("a pull while someone types", () => {
    let root = "";
    let server: ReturnType<typeof serveGit>;
    const source = "First line\nSecond line\nThird line\nFourth line\n";

    beforeAll(async () => {
      root = await mkdtemp(join(tmpdir(), "texfolia-remote-"));
      server = serveGit(root);
      remote = server.url.origin;
    });
    afterAll(async () => {
      await server.stop(true);
      await rm(root, { recursive: true, force: true });
    });

    /** Pulls a changed first line, typing once Git has read the files. */
    const pull = async (name: string, find: string, to: string) => {
      const work = join(root, `${name}-work`);
      const commit = async (text: string) => {
        await writeFile(join(work, "main.tex"), text);
        await git(work, "add", ".");
        await git(work, "commit", "-m", "Change the text");
        await git(work, "push", "origin", "main");
      };
      await git(root, "init", "--bare", "-b", "main", `owner/${name}`);
      await git(root, "init", "-b", "main", work);
      await git(work, "remote", "add", "origin", join(root, "owner", name));
      await commit(source);

      const created = await create(source);
      const { id, node } = created;
      const run = (
        action: Parameters<typeof runGitOperation>[1]["action"],
        more = {},
      ) => runGitOperation(services, { projectId: id, action, ...more });
      await run("link", { remoteUrl: `https://github.com/owner/${name}` });
      await db
        .update(projectNode)
        .set({ deletedAt: new Date() })
        .where(eq(projectNode.id, node.id));
      await run("pull");
      const pulled = { id, node: await main(id) };
      expect(await readDocument(db, s3, id, pulled.node)).toMatchObject({
        text: source,
      });
      await (await openRoom(`${id}:${pulled.node.id}`)).read();

      await commit(source.replace("First", "Remote"));
      beforeRequest = async (command) => {
        if (
          !(command instanceof PutObjectCommand) ||
          !command.input.Key!.endsWith("bundle.json")
        )
          return;
        beforeRequest = null;
        await type(id, pulled.node.id, find, to);
      };
      const result = await run("pull");
      return {
        id,
        nodeId: pulled.node.id,
        note: (result as { note: string }).note,
        read: async () => (await readDocument(db, s3, id, await main(id))).text,
      };
    };

    test("a merge with conflicts can be aborted, or finished with what merged", async () => {
      const work = join(root, "abort-work");
      await git(root, "init", "--bare", "-b", "main", "owner/abort");
      await git(root, "init", "-b", "main", work);
      await git(work, "remote", "add", "origin", join(root, "owner/abort"));
      const push = async (files: Record<string, string>) => {
        for (const [path, text] of Object.entries(files))
          await writeFile(join(work, path), text);
        await git(work, "add", ".");
        await git(work, "commit", "-m", "Change");
        await git(work, "push", "origin", "main");
      };
      await push({
        "main.tex": source,
        "notes.tex": "Notes\n",
        "old.tex": "Old\n",
      });

      const { id } = await create("Unused");
      await db
        .update(projectNode)
        .set({ deletedAt: new Date() })
        .where(eq(projectNode.projectId, id));
      const run = (
        action: Parameters<typeof runGitOperation>[1]["action"],
        more = {},
      ) => runGitOperation(services, { projectId: id, action, ...more });
      const files = async () =>
        Object.fromEntries(
          await Promise.all(
            (await listProjectNodes(db, id)).map(async (node) => [
              node.path,
              (await readDocument(db, s3, id, node)).text,
            ]),
          ),
        );
      const edit = async (path: string, find: string, to: string) => {
        const node = (await listProjectNodes(db, id)).find(
          (item) => item.path === path,
        )!;
        const room = await openRoom(`${id}:${node.id}`);
        await room.read();
        await type(id, node.id, find, to);
        expect(await room.checkpoint()).toEqual({ ok: true });
      };
      await run("link", { remoteUrl: "https://github.com/owner/abort" });
      await run("pull");
      await expect(run("abortMerge")).rejects.toThrow("no merge");

      await edit("main.tex", "First", "Ours");
      await run("stage", { path: "main.tex" });
      await run("commit", { message: "Ours" });
      const before = await files();
      await git(work, "rm", "old.tex");
      await push({
        "main.tex": source.replace("First", "Theirs"),
        "added.tex": "Added\n",
      });
      expect(await run("pull")).toMatchObject({ conflict: true });
      expect((await files())["main.tex"]).toContain("<<<<<<<");
      expect(Object.keys(await files())).toEqual([
        "added.tex",
        "main.tex",
        "notes.tex",
      ]);
      await edit("notes.tex", "Notes", "Typed during the merge");

      expect(await run("abortMerge")).toMatchObject({ ok: true });
      expect(await files()).toEqual({
        ...before,
        "notes.tex": "Typed during the merge\n",
      });
      expect(await run("status")).toMatchObject({
        merge: null,
        changes: [{ path: "notes.tex", staged: false, unstaged: true }],
      });

      await run("stage", { path: "notes.tex" });
      await run("commit", { message: "Notes" });
      expect(await run("pull")).toMatchObject({ conflict: true });
      await edit("main.tex", (await files())["main.tex"], "Resolved\n");
      await run("stage", { path: "main.tex" });
      await run("commit", { message: "Merge" });
      expect(await files()).toEqual({
        "added.tex": "Added\n",
        "main.tex": "Resolved\n",
        "notes.tex": "Typed during the merge\n",
      });
      expect(await run("status")).toMatchObject({ merge: null, changes: [] });
    });

    test("a branch with commits of its own is deleted only by force", async () => {
      const created = await create("One\n");
      const { id } = created;
      const run = (
        action: Parameters<typeof runGitOperation>[1]["action"],
        more = {},
      ) => runGitOperation(services, { projectId: id, action, ...more });
      const commit = async () => {
        await run("stage", { path: "main.tex" });
        await run("commit", { message: "Change" });
      };
      await commit();
      await run("createBranch", { branch: "merged" });
      await run("createBranch", { branch: "draft" });
      await save(created, "One", "Two");
      await commit();
      await expect(run("deleteBranch", { branch: "draft" })).rejects.toThrow(
        "Switch to another branch",
      );
      await run("switchBranch", { branch: "main" });

      expect(await run("deleteBranch", { branch: "merged" })).toMatchObject({
        ok: true,
      });
      expect(await run("deleteBranch", { branch: "draft" })).toMatchObject({
        ok: false,
        unmerged: true,
      });
      expect(await run("status")).toMatchObject({
        branches: ["draft", "main"],
      });
      expect(
        await run("deleteBranch", { branch: "draft", force: true }),
      ).toMatchObject({ ok: true });
      expect(await run("status")).toMatchObject({
        branch: "main",
        branches: ["main"],
      });
    });

    describe("others work while Git waits for the remote", () => {
      let other: Db;
      beforeAll(async () => {
        other = await createDb(DATABASE_URL);
      });
      afterAll(() => other.$client.end());

      /** A project that pulled `main`, before its remote got `feature`. */
      const pulled = async () => {
        const name = crypto.randomUUID();
        const work = join(root, `${name}-work`);
        const bare = join(root, "owner", name);
        await git(root, "init", "--bare", "-b", "main", bare);
        await git(bare, "config", "http.receivepack", "true");
        await git(root, "init", "-b", "main", work);
        await writeFile(join(work, "main.tex"), "Text\n");
        await git(work, "add", ".");
        await git(work, "commit", "-m", "First");
        await git(work, "push", bare, "main");
        const { id } = await create("Text\n");
        await deleteProjectNode(db, id, (await main(id)).id);
        const run = (
          action: Parameters<typeof runGitOperation>[1]["action"],
          more = {},
          from = db,
        ) =>
          runGitOperation(
            { ...services, db: from },
            { projectId: id, action, ...more },
          );
        await run("link", { remoteUrl: `https://github.com/owner/${name}` });
        await run("pull");
        await git(work, "push", bare, "main:feature");
        const status = async () =>
          (await run("status")) as {
            branch: string;
            branches: string[];
            remoteBranches: string[];
          };
        return { id, run, status, bare };
      };

      test("a fetch keeps what they did", async () => {
        const { run, status } = await pulled();
        beforeRemote = async () => {
          beforeRemote = null;
          await run("createBranch", { branch: "theirs" }, other);
        };
        await run("fetch");
        expect(await status()).toMatchObject({
          branch: "theirs",
          remoteBranches: ["feature"],
        });
      });

      test("a push sends the commits that there were", async () => {
        const { id, run, status, bare } = await pulled();
        await addProjectFiles(db, s3, id, [{ path: "new.tex", content: "" }]);
        await run("stage", { path: "new.tex" });
        await run("commit", { message: "Second" });
        beforeRemote = async () => {
          beforeRemote = null;
          await run("createBranch", { branch: "theirs" }, other);
        };
        expect(await run("push")).toMatchObject({ ok: true, branch: "main" });
        expect((await status()).branch).toBe("theirs");
        expect(await git(bare, "log", "--format=%s", "main")).toBe(
          "Second\nFirst\n",
        );

        // The panel shows the message of what failed.
        await git(bare, "config", "http.receivepack", "false");
        expect(await run("push")).toMatchObject({
          ok: false,
          message: expect.stringContaining("403"),
        });
      });

      test("a repository that never rests is left as it is", async () => {
        const { run, status } = await pulled();
        const branches = ["main"];
        beforeRemote = async () => {
          const branch = `theirs-${branches.length}`;
          branches.push(branch);
          await run("createBranch", { branch }, other);
        };
        await expect(run("fetch")).rejects.toMatchObject({ status: 409 });
        expect((await status()).branches).toEqual(branches);
      });
    });

    test("a clone gets one branch, and the others when they are used", async () => {
      const work = join(root, "clone-work");
      const bare = join(root, "owner/clone");
      await git(root, "init", "--bare", "-b", "main", bare);
      await git(bare, "config", "http.receivepack", "true");
      await git(root, "init", "-b", "main", work);
      const push = async (branch: string, path: string, text: string) => {
        await writeFile(join(work, path), text);
        await git(work, "add", ".");
        await git(work, "commit", "-m", `Change ${path}`);
        await git(work, "push", bare, branch);
      };
      await push("main", "main.tex", source);
      await push("main", "notes.tex", "Notes\n");
      await git(work, "checkout", "-b", "feature");
      const large = Buffer.from(
        crypto.getRandomValues(new Uint8Array(60_000)),
      ).toString("base64");
      await push("feature", "large.tex", large);
      await git(work, "checkout", "main");

      const { id } = await createProjectWithFiles(db, s3, {
        organizationId,
        name: `Clone ${crypto.randomUUID()}`,
        files: [],
      });
      const remoteUrl = "https://github.com/owner/clone";
      await db
        .update(project)
        .set({ gitUrl: remoteUrl, gitObjectKey: gitBundleObjectKey(id) })
        .where(eq(project.id, id));
      const inserted = spyOn(db.$client, "query");
      await cloneRemoteIntoProject(services, { projectId: id, remoteUrl });
      const inserts = inserted.mock.calls.filter(([query]) =>
        JSON.stringify(query).includes('insert into \\"project_node\\"'),
      );
      inserted.mockRestore();
      // Both files arrive in one statement.
      expect(inserts).toHaveLength(1);
      expect(objects.get(gitBundleObjectKey(id))!.length).toBeLessThan(50_000);
      const run = (
        action: Parameters<typeof runGitOperation>[1]["action"],
        more = {},
      ) => runGitOperation(services, { projectId: id, action, ...more });
      const paths = async () =>
        (await listProjectNodes(db, id)).map(({ path }) => path);
      expect(await run("status")).toMatchObject({
        branch: "main",
        branches: ["main"],
        remoteBranches: ["feature"],
        changes: [],
        commits: [
          { message: "Change notes.tex" },
          { message: "Change main.tex" },
        ],
      });

      const created = { id, node: await main(id) };
      await save(created, "Fourth", "Our");
      await run("stage", { path: "main.tex" });
      await run("commit", { message: "Ours" });
      await run("createBranch", { branch: "ours" });
      expect(await run("deleteBranch", { branch: "main" })).toMatchObject({
        ok: true,
      });
      expect(await run("status")).toMatchObject({ sync: null });
      await run("createBranch", { branch: "alone" });
      await save(created, "Our", "My");
      await run("stage", { path: "main.tex" });
      await run("commit", { message: "Mine" });
      await run("switchBranch", { branch: "ours" });
      expect(await run("deleteBranch", { branch: "alone" })).toMatchObject({
        unmerged: true,
      });

      await run("switchBranch", { branch: "feature" });
      expect(await paths()).toEqual(["large.tex", "main.tex", "notes.tex"]);
      await run("switchBranch", { branch: "main" });
      expect(await run("status")).toMatchObject({
        sync: { ahead: 0, behind: 0 },
      });
      await save(created, "Fourth", "Our");
      await run("stage", { path: "main.tex" });
      await run("commit", { message: "Ours again" });
      await push("main", "main.tex", source.replace("First", "Their"));
      await run("fetch");
      expect(await run("status")).toMatchObject({
        sync: { ahead: 1, behind: 1 },
      });
      expect(await run("pull")).toMatchObject({ conflict: false });
      expect((await readDocument(db, s3, id, await main(id))).text).toBe(
        "Their line\nSecond line\nThird line\nOur line\n",
      );
      expect(await run("push")).toMatchObject({ ok: true });
      expect(await run("status")).toMatchObject({
        sync: { ahead: 0, behind: 0 },
      });
      expect(await git(bare, "show", "main:main.tex")).toContain("Our line");
    });

    test("keeps both changes when they are apart", async () => {
      const { id, note, read } = await pull("apart", "Fourth", "Typed");
      expect(note).toBe("Pulled main.");
      expect(await read()).toBe(
        "Remote line\nSecond line\nThird line\nTyped line\n",
      );
      expect((await main(id)).draft).toBe(true);
      await checkpointDrafts(db, id);
      expect((await main(id)).draft).toBe(false);
    });

    test.each([
      ["draft", "Typed line\n"],
      ["saved", "Remote line\n"],
    ] as const)(
      "asks which to keep when they conflict: %s",
      async (keep, line) => {
        const { id, nodeId, note, read } = await pull(keep, "First", "Typed");
        expect(note).toContain("conflict in main.tex");
        // Nothing is lost or stored until someone chooses.
        expect(await read()).toStartWith("Typed line\n");
        await expect(checkpointDrafts(db, id)).rejects.toMatchObject({
          status: 409,
        });

        await resolveDraftConflict(id, nodeId, keep);
        expect(await read()).toBe(source.replace("First line\n", line));
        await checkpointDrafts(db, id);
        expect((await main(id)).draft).toBe(false);
      },
    );
  });
});
