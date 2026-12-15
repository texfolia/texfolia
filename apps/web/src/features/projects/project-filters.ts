import type { ProjectRow } from "~/data/projects/load";

export type OwnerFilter = "all" | "mine" | "shared";
export type ProjectSort = "modified" | "name";

export type ProjectFilters = {
  owner: OwnerFilter;
  tags: readonly string[];
};

export const noFilters: ProjectFilters = { owner: "all", tags: [] };

export function isFiltered(filters: ProjectFilters) {
  return filters.owner !== "all" || filters.tags.length > 0;
}

export function ownedBy(project: ProjectRow, userId: string | null) {
  return project.people.some(
    (person) => person.role === "owner" && person.id === userId,
  );
}

/** Keeps projects that match the owner choice and any of the chosen tags. */
export function filterProjects(
  projects: readonly ProjectRow[],
  filters: ProjectFilters,
  userId: string | null,
) {
  const tags = new Set(filters.tags);
  return projects.filter((project) => {
    if (filters.owner !== "all" && userId) {
      const mine = ownedBy(project, userId);
      if (filters.owner === "mine" ? !mine : mine) return false;
    }
    return !tags.size || project.tags.some((tag) => tags.has(tag.name));
  });
}

/** Every tag on these projects once, by name, with the color it last had. */
export function projectTags(projects: readonly ProjectRow[]) {
  const tags = new Map<string, string>();
  for (const project of projects)
    for (const tag of project.tags) tags.set(tag.name, tag.color);
  return [...tags]
    .map(([name, color]) => ({ name, color }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const dayMs = 24 * 60 * 60 * 1000;

const recency = [
  { id: "day", label: "Past day", within: dayMs },
  { id: "week", label: "Past week", within: 7 * dayMs },
  { id: "month", label: "Past month", within: 30 * dayMs },
  { id: "older", label: "Older", within: Infinity },
] as const;

export type RecencyGroup<Row> = {
  id: (typeof recency)[number]["id"];
  label: string;
  rows: Row[];
};

/** Splits rows, newest first, into past day, week, month and older. */
export function groupByRecency<Row>(
  rows: readonly Row[],
  changedAt: (row: Row) => Date,
  now: number,
): RecencyGroup<Row>[] {
  const groups = recency.map(({ id, label }) => ({
    id,
    label,
    rows: [] as Row[],
  }));
  for (const row of rows) {
    const elapsed = now - changedAt(row).getTime();
    const index = recency.findIndex((bucket) => elapsed < bucket.within);
    groups[index]!.rows.push(row);
  }
  return groups.filter((group) => group.rows.length > 0);
}
