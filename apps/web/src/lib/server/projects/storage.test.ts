import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  mock,
  test,
} from "bun:test";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  NoSuchKey,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { eq } from "drizzle-orm";
import webHttp from "isomorphic-git/http/web";

import type { ProjectCollaboration } from "../collaboration/room";
import { createDb, type Db } from "../db/index";
import {
  member,
  objectGarbage,
  organization,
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
    if (command instanceof GetObjectCommand) {
      const stored = objects.get(command.input.Key!);
      if (!stored) throw new NoSuchKey({ message: "gone", $metadata: {} });
      return {
        Body: {
          transformToString: async () => new TextDecoder().decode(stored),
          transformToByteArray: async () => stored,
        },
      };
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
// Mocking the module also replaces what this file imported from it.
const { request } = webHttp;
void mock.module("isomorphic-git/http/web", () => ({
  default: {
    request: (options: Parameters<typeof request>[0]) =>
      request({
        ...options,
        url: options.url.replace("https://github.com", remote),
      }),
  },
}));

const { ProjectCollaboration: Room } = await import("../collaboration/room");
const { checkpointDrafts, readDocument, resolveDraftConflict } =
  await import("../collaboration");
const { runGitOperation } = await import("../git");
const { BUILD_LOST_AFTER_MS, collectGarbage, withProjectObjects } =
  await import("./garbage");
const { createProjectWithFiles, permanentlyDeleteProject } =
  await import("./lifecycle");
const { listProjectNodes, MissingSourceObject } = await import("./tree");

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

  test("a missing object is an error, not an empty file", async () => {
    const { id, node } = await create("Text");
    objects.delete(node.objectKey!);
    await expect(readDocument(db, s3, id, node)).rejects.toThrow(
      MissingSourceObject,
    );
    await expect(
      runGitOperation(services, { projectId: id, action: "status" }),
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

  test("a deleted project loses everything, including late uploads", async () => {
    const [deleted, other] = [await create("Gone"), await create("Kept")];
    await save(deleted, "Gone", "Edited");
    expect(await permanentlyDeleteProject(db, deleted.id, userId)).toEqual({
      ok: true,
    });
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

    test("keeps both changes when they are apart", async () => {
      const { id, note, read } = await pull("apart", "Fourth", "Typed");
      expect(note).toBe("Pulled main.");
      expect(await read()).toBe(
        "Remote line\nSecond line\nThird line\nTyped line\n",
      );
      expect(await checkpointDrafts(db, id)).toEqual({ ok: true, stored: 1 });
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
        expect(await checkpointDrafts(db, id)).toMatchObject({ status: 409 });

        await resolveDraftConflict(id, nodeId, keep);
        expect(await read()).toBe(source.replace("First line\n", line));
        expect(await checkpointDrafts(db, id)).toMatchObject({ ok: true });
        expect((await main(id)).draft).toBe(false);
      },
    );
  });
});
