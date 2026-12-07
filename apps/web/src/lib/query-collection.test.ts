import { afterEach, expect, test } from "bun:test";

import { createLiveQueryCollection } from "@tanstack/react-db";

import { createQueryCollection } from "./query-collection";

type Row = { id: string; name: string };
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

test("a new row appears optimistically and settles to the server's canonical value", async () => {
  const response = Promise.withResolvers<Row>();
  const { collection: rows } = createQueryCollection<Row>({
    queryKey: ["rows"],
    initialData: [],
    getKey: (row) => row.id,
    onInsert: async ({ transaction, collection }) => {
      const [mutation] = transaction.mutations;
      const canonical = await response.promise;
      if (canonical.id !== mutation.modified.id) {
        await collection.utils.writeInsert(canonical);
      } else {
        await collection.utils.writeInsert(canonical);
      }
    },
  });
  const view = createLiveQueryCollection({
    query: (q) => q.from({ row: rows }),
  });
  cleanups.push(
    () => view.cleanup(),
    () => rows.cleanup(),
  );
  await view.preload();
  const transaction = rows.insert({ id: "chapter", name: "draft.tex" });

  expect(rows.get("chapter")?.name).toBe("draft.tex");
  expect(view.toArray.map((row) => row.name)).toEqual(["draft.tex"]);

  response.resolve({ id: "chapter", name: "chapter.tex" });
  await transaction.when("settled");

  expect(rows.get("chapter")?.name).toBe("chapter.tex");
  expect(view.toArray.map((row) => row.name)).toEqual(["chapter.tex"]);
});

test("a rejected insert is removed from the live query", async () => {
  const response = Promise.withResolvers<Row>();
  const { collection: rows } = createQueryCollection<Row>({
    queryKey: ["rows"],
    initialData: [],
    getKey: (row) => row.id,
    onInsert: async ({ collection }) => {
      await collection.utils.writeInsert(await response.promise);
    },
  });
  cleanups.push(() => rows.cleanup());
  await rows.preload();
  const transaction = rows.insert({ id: "chapter", name: "duplicate.tex" });

  expect(rows.has("chapter")).toBe(true);

  response.reject(new Error("duplicate"));

  await expect(transaction.when("settled")).rejects.toThrow("duplicate");
  expect(rows.has("chapter")).toBe(false);
});

test("an update applies optimistically, settles on success, and rolls back on failure", async () => {
  const ok = Promise.withResolvers<void>();
  const fail = Promise.withResolvers<void>();
  let attempt = 0;
  const { collection: rows } = createQueryCollection<Row>({
    queryKey: ["rows"],
    initialData: [{ id: "file", name: "main.tex" }],
    getKey: (row) => row.id,
    onUpdate: async ({ transaction, collection }) => {
      attempt += 1;
      const [mutation] = transaction.mutations;
      if (attempt === 1) {
        await ok.promise;
        await collection.utils.writeUpdate(mutation.modified);
      } else {
        await fail.promise;
      }
    },
  });
  cleanups.push(() => rows.cleanup());
  await rows.preload();

  const first = rows.update("file", (draft) => {
    draft.name = "thesis.tex";
  });

  expect(rows.get("file")?.name).toBe("thesis.tex");

  ok.resolve();
  await first.when("settled");

  expect(rows.get("file")?.name).toBe("thesis.tex");

  const second = rows.update("file", (draft) => {
    draft.name = "forbidden.tex";
  });

  expect(rows.get("file")?.name).toBe("forbidden.tex");

  fail.reject(new Error("forbidden"));

  await expect(second.when("settled")).rejects.toThrow("forbidden");
  expect(rows.get("file")?.name).toBe("thesis.tex");
});

test("deletion rolls back on failure and stays removed after acknowledgement", async () => {
  const response = Promise.withResolvers<void>();
  const { collection: rows } = createQueryCollection<Row>({
    queryKey: ["rows"],
    initialData: [{ id: "project", name: "Thesis" }],
    getKey: (row) => row.id,
    onDelete: async ({ transaction, collection }) => {
      await response.promise;
      await collection.utils.writeDelete(transaction.mutations[0].key);
    },
  });
  cleanups.push(() => rows.cleanup());
  await rows.preload();
  const transaction = rows.delete("project");

  expect(rows.has("project")).toBe(false);

  response.reject(new Error("offline"));

  await expect(transaction.when("settled")).rejects.toThrow("offline");
  expect(rows.get("project")?.name).toBe("Thesis");

  const { collection: confirmed } = createQueryCollection<Row>({
    queryKey: ["rows"],
    initialData: rows.toArray,
    getKey: (row) => row.id,
    onDelete: async ({ transaction, collection }) => {
      await collection.utils.writeDelete(transaction.mutations[0].key);
    },
  });
  cleanups.push(() => confirmed.cleanup());
  await confirmed.preload();
  await confirmed.delete("project").when("settled");

  expect(confirmed.has("project")).toBe(false);
});

test("collections created for different route owners do not share rows", async () => {
  const { collection: first } = createQueryCollection<Row>({
    queryKey: ["projects"],
    initialData: [{ id: "private", name: "Thesis" }],
    getKey: (row) => row.id,
    onInsert: async ({ transaction, collection }) => {
      await collection.utils.writeInsert(transaction.mutations[0].modified);
    },
  });
  const { collection: second } = createQueryCollection<Row>({
    queryKey: ["projects"],
    initialData: [],
    getKey: (row) => row.id,
    onInsert: async ({ transaction, collection }) => {
      await collection.utils.writeInsert(transaction.mutations[0].modified);
    },
  });
  cleanups.push(
    () => first.cleanup(),
    () => second.cleanup(),
  );
  await Promise.all([first.preload(), second.preload()]);
  await first.insert({ id: "new", name: "Paper" }).when("settled");

  expect(second.toArray).toEqual([]);
});

test("remote snapshots reconcile a live query without losing optimistic writes", async () => {
  const response = Promise.withResolvers<Row>();
  let snapshot: Row[] = [{ id: "old", name: "old.tex" }];
  const { collection: rows } = createQueryCollection<Row>({
    queryKey: ["nodes"],
    initialData: snapshot,
    queryFn: async () => snapshot,
    getKey: (row) => row.id,
    onInsert: async ({ collection }) => {
      await collection.utils.writeInsert(await response.promise);
    },
  });
  const view = createLiveQueryCollection({
    query: (q) => q.from({ row: rows }),
  });
  cleanups.push(
    () => view.cleanup(),
    () => rows.cleanup(),
  );
  await view.preload();
  const transaction = rows.insert({ id: "local", name: "draft.tex" });
  snapshot = [{ id: "remote", name: "chapter.tex" }];
  const refreshed = rows.utils.refetch();

  expect(rows.has("local")).toBe(true);

  response.resolve({ id: "local", name: "draft.tex" });
  await transaction.when("settled");
  await refreshed;

  expect(view.toArray.map((row) => row.name).sort()).toEqual([
    "chapter.tex",
    "draft.tex",
  ]);
  expect(rows.has("old")).toBe(false);
});
