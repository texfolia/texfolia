import { expect, test } from "bun:test";

import type { ProjectRow } from "~/data/projects/load";

import {
  filterProjects,
  groupByRecency,
  isFiltered,
  noFilters,
  projectTags,
} from "./project-filters";

const me = "user-me";
const day = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 14, 12);

function project(
  name: string,
  owner: string,
  tags: string[] = [],
  ageMs = 0,
): ProjectRow {
  return {
    id: name,
    name,
    canManage: owner === me,
    tags: tags.map((tag) => ({ name: tag, color: "#3b82f6" })),
    people: [
      { id: owner, name: owner, image: null, role: "owner" },
      { id: "user-other", name: "Other", image: null, role: "editor" },
    ],
    changedAt: new Date(now - ageMs),
  };
}

const thesis = project("Thesis", me, ["research", "draft"]);
const paper = project("Paper", "user-ada", ["research"]);
const notes = project("Notes", me);

test("owner filter splits mine from shared, and waits for the account", () => {
  const all = [thesis, paper, notes];

  expect(filterProjects(all, { ...noFilters, owner: "mine" }, me)).toEqual([
    thesis,
    notes,
  ]);
  expect(filterProjects(all, { ...noFilters, owner: "shared" }, me)).toEqual([
    paper,
  ]);
  expect(filterProjects(all, { ...noFilters, owner: "mine" }, null)).toEqual(
    all,
  );
});

test("tag filter keeps projects with any chosen tag", () => {
  const all = [thesis, paper, notes];

  expect(filterProjects(all, { owner: "all", tags: ["draft"] }, me)).toEqual([
    thesis,
  ]);
  expect(
    filterProjects(all, { owner: "shared", tags: ["research"] }, me),
  ).toEqual([paper]);
  expect(isFiltered(noFilters)).toBe(false);
  expect(isFiltered({ owner: "all", tags: ["draft"] })).toBe(true);
});

test("lists each tag once, by name", () => {
  expect(projectTags([thesis, paper, notes]).map((tag) => tag.name)).toEqual([
    "draft",
    "research",
  ]);
});

test("groups rows by how recently they changed", () => {
  const rows = [
    project("a", me, [], 2 * 60 * 60 * 1000),
    project("b", me, [], 3 * day),
    project("c", me, [], 40 * day),
  ];
  const groups = groupByRecency(rows, (row) => row.changedAt, now);

  expect(
    groups.map((group) => [group.label, group.rows.map((r) => r.id)]),
  ).toEqual([
    ["Past day", ["a"]],
    ["Past week", ["b"]],
    ["Older", ["c"]],
  ]);
});
