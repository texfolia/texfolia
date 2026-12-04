import {
  createContext,
  type ReactNode,
  useContext,
  useSyncExternalStore,
} from "react";
import * as v from "valibot";

import {
  createProject,
  getProjects,
  type Project,
  renameProject,
  setProjectTags,
  trashProject,
} from "#/lib/projects/project.functions";
import {
  projectNameSchema,
  projectTagsSchema,
  renameProjectSchema,
} from "#/lib/projects/project.schema";
import { createQueryCollection } from "#/lib/query-collection";

type ProjectsPage = { projects: Project[]; nextCursor: string | null };

export function createProjectsStore({
  initial,
  ownerId,
}: {
  initial: ProjectsPage;
  ownerId: string;
}) {
  // Pagination state lives outside the collection, so components subscribe to
  // it separately through useProjectsPagination. A failed page stops infinite
  // scrolling until the viewer retries, so a broken request cannot loop.
  let pagination = {
    nextCursor: initial.nextCursor,
    loading: false,
    failed: false,
  };
  let pages = 1;
  const listeners = new Set<() => void>();
  const setPagination = (next: Partial<typeof pagination>) => {
    pagination = { ...pagination, ...next };
    for (const listener of listeners) listener();
  };

  async function fetchLoadedPages() {
    const rows: Project[] = [];
    let cursor: string | null | undefined;
    for (let loaded = 0; loaded < pages; loaded += 1) {
      const page = await getProjects({
        data: cursor ? { cursor } : undefined,
      });
      rows.push(...page.projects);
      cursor = page.nextCursor;
      if (!cursor) break;
    }
    setPagination({ nextCursor: cursor ?? null, failed: false });
    return rows;
  }

  const { collection: projects } = createQueryCollection<Project>({
    queryKey: ["projects", ownerId],
    initialData: initial.projects,
    queryFn: fetchLoadedPages,
    getKey: (row) => row.id,
    onInsert: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        const created = await createProject({
          data: { id: mutation.modified.id, name: mutation.modified.name },
        });
        await collection.utils.writeInsert(created);
      }
    },
    onUpdate: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        const { original, modified } = mutation;
        if (modified.name !== original.name) {
          await renameProject({
            data: { projectId: modified.id, name: modified.name },
          });
        }
        if (
          modified.tags.length !== original.tags.length ||
          modified.tags.some((tag, index) => tag !== original.tags[index])
        ) {
          await setProjectTags({
            data: { projectId: modified.id, tags: modified.tags },
          });
        }
        await collection.utils.writeUpdate(modified);
      }
    },
    onDelete: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        await trashProject({ data: { projectId: mutation.original.id } });
        await collection.utils.writeDelete(mutation.key);
      }
    },
  });

  return {
    ownerId,
    projects,
    pagination: {
      get: () => pagination,
      subscribe(listener: () => void) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    async loadMore() {
      const cursor = pagination.nextCursor;
      if (!cursor || pagination.loading) return;
      setPagination({ loading: true, failed: false });
      try {
        const page = await getProjects({ data: { cursor } });
        const fresh = page.projects.filter((row) => !projects.has(row.id));
        if (fresh.length) await projects.utils.writeUpsert(fresh);
        pages += 1;
        setPagination({ nextCursor: page.nextCursor, loading: false });
      } catch {
        setPagination({ loading: false, failed: true });
      }
    },
    // Reload as many pages as the viewer has already loaded.
    async refresh() {
      await projects.utils.refetch({ throwOnError: true });
    },
    async create(name: string) {
      const id = crypto.randomUUID();
      const now = new Date();
      await projects
        .insert({
          id,
          name: v.parse(projectNameSchema, name),
          ownerId,
          organizationId: null,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
          formatIndent: 2,
          formatWrap: true,
          formatWidth: 80,
          spellcheckLanguage: "en-US",
          grammarCheck: true,
          engine: "pdflatex",
          mainFile: null,
          organizationRole: null,
          collaborators: [],
          owner: null,
          people: [],
          tags: [],
          role: "editor",
          canWrite: true,
          canComment: true,
          guest: false,
          canManage: true,
        })
        .when("settled");
      return id;
    },
    async rename(id: string, name: string) {
      const parsed = v.parse(renameProjectSchema, { projectId: id, name });
      await projects
        .update(id, (draft) => {
          draft.name = parsed.name;
          draft.updatedAt = new Date();
        })
        .when("settled");
    },
    async setTags(id: string, tags: string[]) {
      const parsed = v.parse(projectTagsSchema, { projectId: id, tags });
      await projects
        .update(id, (draft) => {
          draft.tags = parsed.tags;
        })
        .when("settled");
    },
    // Moves the project to the trash.
    async remove(id: string) {
      await projects.delete(id).when("settled");
    },
  };
}

const ProjectsContext = createContext<ReturnType<
  typeof createProjectsStore
> | null>(null);

export function ProjectsProvider({
  store,
  children,
}: {
  store: ReturnType<typeof createProjectsStore>;
  children: ReactNode;
}) {
  return <ProjectsContext value={store}>{children}</ProjectsContext>;
}

export function useProjects() {
  const store = useContext(ProjectsContext);
  if (!store) throw new Error("Missing projects provider");
  return store;
}

export function useProjectsPagination() {
  const { pagination } = useProjects();
  return useSyncExternalStore(
    pagination.subscribe,
    pagination.get,
    pagination.get,
  );
}
