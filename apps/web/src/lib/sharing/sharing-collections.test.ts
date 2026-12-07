import { afterEach, expect, test } from "bun:test";

import {
  createProjectAccessStore,
  createShareLinksStore,
  type ProjectAccess,
  type ProjectAccessApi,
  type ShareLinksApi,
} from "./sharing-collections";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const initialAccess: ProjectAccess = {
  canManage: true,
  owner: { id: "owner-1", name: "Nate", email: "nate@example.com" },
  organization: {
    name: "Lab",
    role: "viewer",
    managers: [],
    members: [],
    teams: [
      { id: "team-1", name: "Physics", role: "commenter" },
      { id: "team-2", name: "Math", role: null },
    ],
  },
  people: [
    { id: "user-1", name: "Ada", email: "ada@example.com", role: "viewer" },
  ],
};

function makeAccessApi(
  overrides: Partial<ProjectAccessApi> = {},
): ProjectAccessApi {
  return {
    getProjectAccess: async () => structuredClone(initialAccess),
    grantProjectAccess: async () => {},
    revokeProjectAccess: async () => {},
    setOrganizationRole: async () => {},
    grantTeamAccess: async () => {},
    revokeTeamAccess: async () => {},
    ...overrides,
  };
}

test("person role updates optimistically and rolls back on server rejection", async () => {
  const gate = Promise.withResolvers<void>();
  const store = createProjectAccessStore(
    "proj-1",
    makeAccessApi({
      grantProjectAccess: () => gate.promise,
    }),
  );
  cleanups.push(() => store.cleanup());
  await store.refresh();

  const pending = store.setPersonRole("user-1", "editor");

  expect(store.people.get("user-1")?.role).toBe("editor");

  gate.reject(new Error("forbidden"));

  await expect(pending).rejects.toThrow("forbidden");
  expect(store.people.get("user-1")?.role).toBe("viewer");
});

test("person removal and team/org updates apply optimistically and settle", async () => {
  const store = createProjectAccessStore("proj-1", makeAccessApi());
  cleanups.push(() => store.cleanup());
  await store.refresh();

  await store.setOrganizationRole("editor");

  expect(store.meta.get("proj-1")?.organizationRole).toBe("editor");

  await store.setTeamRole("team-2", "commenter");

  expect(store.teams.get("team-2")?.role).toBe("commenter");

  await store.setTeamRole("team-1", null);

  expect(store.teams.get("team-1")?.role).toBeNull();

  await store.removePerson("user-1");

  expect(store.people.has("user-1")).toBe(false);
});

test("share link revoke applies optimistically and rolls back on failure", async () => {
  const gate = Promise.withResolvers<void>();
  const api: ShareLinksApi = {
    listShareLinks: async () => ({
      links: [
        { id: "link-1", role: "viewer", createdAt: new Date("2026-01-01") },
      ],
    }),
    createShareLink: async () => ({
      id: "link-2",
      role: "editor",
      createdAt: new Date("2026-01-02"),
      token: "secret-token",
      notification: "none",
    }),
    revokeShareLink: () => gate.promise,
  };
  const store = createShareLinksStore("proj-1", api);
  cleanups.push(() => store.cleanup());
  await store.links.preload();

  const revoking = store.revoke("link-1");

  expect(store.links.has("link-1")).toBe(false);

  gate.reject(new Error("offline"));

  await expect(revoking).rejects.toThrow("offline");
  expect(store.links.has("link-1")).toBe(true);
});
