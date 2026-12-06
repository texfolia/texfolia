import { fuzzyFilter } from "./fuzzy";

export type ProjectSummary = {
  id: string;
  name: string;
  updatedAt?: Date | string;
};

const maxRecent = 8;
const recentMemory = new Map<string, string[]>();

export const recentProjectsKey = (userId: string) =>
  `texfolia.recent-projects.v1:${userId}`;

export function readRecentProjects(userId: string): string[] {
  try {
    const raw = localStorage.getItem(recentProjectsKey(userId));
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const ids = [
          ...new Set(parsed.filter((v): v is string => typeof v === "string")),
        ].slice(0, 20);
        recentMemory.set(userId, ids);
        return ids;
      }
    }
  } catch {
    // Storage may be disabled or blocked; fall back to in-memory recency.
  }
  return [...(recentMemory.get(userId) ?? [])];
}

export function recordRecentProject(userId: string, projectId: string) {
  const next = [
    projectId,
    ...readRecentProjects(userId).filter((id) => id !== projectId),
  ].slice(0, 20);
  recentMemory.set(userId, next);
  try {
    localStorage.setItem(recentProjectsKey(userId), JSON.stringify(next));
  } catch {
    // In-memory recency still covers this session.
  }
  return next;
}

export function orderProjects({
  projects,
  currentId,
  currentName,
  recentIds,
  query,
}: {
  projects: readonly ProjectSummary[];
  currentId: string;
  currentName: string;
  recentIds: readonly string[];
  query: string;
}) {
  const byId = new Map<string, ProjectSummary>();
  for (const project of projects) byId.set(project.id, project);
  if (!byId.has(currentId))
    byId.set(currentId, { id: currentId, name: currentName });

  const recentOrder = [
    currentId,
    ...recentIds.filter((id) => id !== currentId),
  ];
  const recentRank = new Map(recentOrder.map((id, i) => [id, i]));
  const timeOf = (value: Date | string | undefined) =>
    value instanceof Date
      ? value.getTime()
      : value
        ? Date.parse(value) || 0
        : 0;
  const byUpdated = (a: ProjectSummary, b: ProjectSummary) =>
    timeOf(b.updatedAt) - timeOf(a.updatedAt) || a.name.localeCompare(b.name);

  if (query.trim()) {
    const ordered = [...byId.values()].sort((a, b) => {
      const ra = recentRank.get(a.id) ?? Infinity;
      const rb = recentRank.get(b.id) ?? Infinity;
      return ra !== rb ? ra - rb : byUpdated(a, b);
    });
    const matches = fuzzyFilter(query, ordered, (p) => p.name).map(
      ({ item }) => item,
    );
    return { searching: true as const, recent: [], others: [], matches };
  }

  const recent = recentOrder
    .map((id) => byId.get(id))
    .filter((item): item is ProjectSummary => item !== undefined)
    .slice(0, maxRecent);
  const recentSet = new Set(recent.map((item) => item.id));
  const others = [...byId.values()]
    .filter((item) => !recentSet.has(item.id))
    .sort(byUpdated);
  return { searching: false as const, recent, others, matches: [] };
}
