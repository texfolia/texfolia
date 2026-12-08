import { afterEach, expect, test } from "bun:test";

import {
  type AssistantThreadsApi,
  createAssistantThreadsStore,
} from "./assistant-threads-collection";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

function makeApi(
  overrides: Partial<AssistantThreadsApi> = {},
): AssistantThreadsApi {
  return {
    list: async () => ({
      threads: [
        {
          id: "00000000-0000-4000-8000-000000000001",
          title: "First chat",
          model: null,
          visibility: "private",
          mode: "edit",
          activeRun: null,
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      more: false,
    }),
    create: async () => ({
      thread: {
        id: "00000000-0000-4000-8000-000000000002",
        title: "New chat",
        model: null,
        visibility: "private",
        mode: "edit",
        activeRun: null,
        updatedAt: "2026-01-02T00:00:00.000Z",
      },
      messages: [],
    }),
    rename: async () => {},
    remove: async () => {},
    ...overrides,
  };
}

test("rename applies optimistically and rolls back on failure", async () => {
  let listCalls = 0;
  const base = makeApi();
  const gate = Promise.withResolvers<void>();
  const store = createAssistantThreadsStore(
    "proj-1",
    makeApi({
      list: async (projectId, limit, signal) => {
        listCalls++;
        return base.list(projectId, limit, signal);
      },
      rename: () => gate.promise,
    }),
  );
  cleanups.push(() => store.cleanup());

  expect(listCalls).toBe(0);

  await store.refresh();

  expect(listCalls).toBe(1);

  const id = "00000000-0000-4000-8000-000000000001";
  const renaming = store.rename(id, "Renamed chat");

  expect(store.threads.get(id)?.title).toBe("Renamed chat");

  gate.reject(new Error("offline"));

  await expect(renaming).rejects.toThrow("offline");
  expect(store.threads.get(id)?.title).toBe("First chat");
});

test("delete applies optimistically and rolls back on failure", async () => {
  const gate = Promise.withResolvers<void>();
  const store = createAssistantThreadsStore(
    "proj-1",
    makeApi({ remove: () => gate.promise }),
  );
  cleanups.push(() => store.cleanup());
  await store.refresh();

  const id = "00000000-0000-4000-8000-000000000001";
  const removing = store.remove(id);

  expect(store.threads.has(id)).toBe(false);

  gate.reject(new Error("forbidden"));

  await expect(removing).rejects.toThrow("forbidden");
  expect(store.threads.has(id)).toBe(true);
});

test("create inserts optimistically and settles to server thread", async () => {
  const gate = Promise.withResolvers<void>();
  const store = createAssistantThreadsStore(
    "proj-1",
    makeApi({
      create: async () => {
        await gate.promise;
        return {
          thread: {
            id: "00000000-0000-4000-8000-000000000002",
            title: "New chat",
            model: null,
            visibility: "private",
            mode: "edit",
            activeRun: null,
            updatedAt: "2026-01-02T00:00:00.000Z",
          },
          messages: [],
        };
      },
    }),
  );
  cleanups.push(() => store.cleanup());
  await store.refresh();

  const creating = store.create();

  expect(store.threads.toArray).toHaveLength(2);

  gate.resolve();
  const created = await creating;

  expect(created.thread.id).toBe("00000000-0000-4000-8000-000000000002");
  expect(store.threads.toArray).toHaveLength(2);
  expect(store.threads.has("00000000-0000-4000-8000-000000000002")).toBe(true);
});
