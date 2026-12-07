import { expect, test } from "bun:test";

import { orderProjects } from "#/lib/workspace/recent-projects";

const sample = [
  { id: "a", name: "Alpha", updatedAt: new Date("2026-01-01T00:00:00Z") },
  { id: "b", name: "Beta", updatedAt: new Date("2026-01-02T00:00:00Z") },
  { id: "c", name: "Gamma", updatedAt: new Date("2026-01-05T00:00:00Z") },
];

test("lists recently opened projects first before other projects", () => {
  const list = orderProjects({
    projects: sample,
    currentId: "b",
    currentName: "Beta",
    recentIds: ["b", "a", "deleted"],
    query: "",
  });

  expect(list.searching).toBe(false);
  expect(list.recent.map((p) => p.id)).toEqual(["b", "a"]);
  expect(list.others.map((p) => p.id)).toEqual(["c"]);
});

test("searches all accessible projects by name with recent matches first on ties", () => {
  const list = orderProjects({
    projects: [
      ...sample,
      {
        id: "d",
        name: "Beta Notes",
        updatedAt: new Date("2026-01-06T00:00:00Z"),
      },
    ],
    currentId: "a",
    currentName: "Alpha",
    recentIds: ["a", "b"],
    query: "beta",
  });

  expect(list.searching).toBe(true);
  expect(list.matches.map((p) => p.id)).toEqual(["b", "d"]);
});

test("always includes the current project even before the list loads", () => {
  const list = orderProjects({
    projects: [],
    currentId: "a",
    currentName: "Alpha",
    recentIds: [],
    query: "",
  });

  expect(list.recent).toEqual([{ id: "a", name: "Alpha" }]);
  expect(list.others).toEqual([]);
});
