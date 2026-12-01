import type { ProjectRole } from "#/lib/projects/roles";
import {
  createCollectionQueryClient,
  createQueryCollection,
} from "#/lib/query-collection";
import type {
  createShareLink,
  getProjectAccess,
  listShareLinks,
} from "#/lib/sharing/project-sharing.functions";

export type ProjectAccess = Awaited<ReturnType<typeof getProjectAccess>>;
export type ProjectAccessPerson = ProjectAccess["people"][number];
export type ProjectAccessTeam = NonNullable<
  ProjectAccess["organization"]
>["teams"][number];

export type ProjectAccessMeta = {
  id: string;
  canManage: boolean;
  owner: ProjectAccess["owner"];
  organizationName: string | null;
  organizationRole: ProjectRole | null;
};

export type ShareLinkRow = Awaited<
  ReturnType<typeof listShareLinks>
>["links"][number];
export type CreatedShareLink = Awaited<ReturnType<typeof createShareLink>>;

export type ProjectAccessApi = {
  getProjectAccess: (projectId: string) => Promise<ProjectAccess>;
  grantProjectAccess: (input: {
    projectId: string;
    email: string;
    role: ProjectRole;
  }) => Promise<unknown>;
  revokeProjectAccess: (input: {
    projectId: string;
    userId: string;
  }) => Promise<unknown>;
  setOrganizationRole: (input: {
    projectId: string;
    role: ProjectRole | null;
  }) => Promise<unknown>;
  grantTeamAccess: (input: {
    projectId: string;
    teamId: string;
    role: ProjectRole;
  }) => Promise<unknown>;
  revokeTeamAccess: (input: {
    projectId: string;
    teamId: string;
  }) => Promise<unknown>;
};

export type ShareLinksApi = {
  listShareLinks: (projectId: string) => Promise<{ links: ShareLinkRow[] }>;
  createShareLink: (input: {
    projectId: string;
    role: ProjectRole;
    recipientEmail?: string;
  }) => Promise<CreatedShareLink>;
  revokeShareLink: (input: {
    projectId: string;
    linkId: string;
  }) => Promise<unknown>;
};

export function createProjectAccessStore(
  projectId: string,
  api: ProjectAccessApi,
) {
  const queryClient = createCollectionQueryClient();
  let latestMeta: ProjectAccessMeta[] = [];
  let latestPeople: ProjectAccessPerson[] = [];
  let latestTeams: ProjectAccessTeam[] = [];

  const { collection: meta } = createQueryCollection<ProjectAccessMeta>({
    queryClient,
    queryKey: ["project-access-meta", projectId],
    initialData: [],
    queryFn: () => latestMeta,
    getKey: (row) => row.id,
    onUpdate: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        const modified = mutation.modified;
        await api.setOrganizationRole({
          projectId,
          role: modified.organizationRole,
        });
        latestMeta = [modified];
        await collection.utils.writeUpdate(modified);
      }
    },
  });

  const { collection: people } = createQueryCollection<ProjectAccessPerson>({
    queryClient,
    queryKey: ["project-access-people", projectId],
    initialData: [],
    queryFn: () => latestPeople,
    getKey: (row) => row.id,
    onInsert: async ({ transaction }) => {
      for (const mutation of transaction.mutations) {
        const email = mutation.modified.email;
        if (!email) throw new Error("Email is required.");
        await api.grantProjectAccess({
          projectId,
          email,
          role: mutation.modified.role,
        });
      }
      await refresh();
    },
    onUpdate: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        const modified = mutation.modified;
        if (!modified.email) throw new Error("Email is required.");
        await api.grantProjectAccess({
          projectId,
          email: modified.email,
          role: modified.role,
        });
        latestPeople = latestPeople.map((person) =>
          person.id === modified.id ? modified : person,
        );
        await collection.utils.writeUpdate(modified);
      }
    },
    onDelete: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        await api.revokeProjectAccess({
          projectId,
          userId: mutation.original.id,
        });
        latestPeople = latestPeople.filter(
          (person) => person.id !== mutation.original.id,
        );
        await collection.utils.writeDelete(mutation.key);
      }
    },
  });

  const { collection: teams } = createQueryCollection<ProjectAccessTeam>({
    queryClient,
    queryKey: ["project-access-teams", projectId],
    initialData: [],
    queryFn: () => latestTeams,
    getKey: (row) => row.id,
    onUpdate: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        const modified = mutation.modified;
        if (modified.role) {
          await api.grantTeamAccess({
            projectId,
            teamId: modified.id,
            role: modified.role,
          });
        } else {
          await api.revokeTeamAccess({
            projectId,
            teamId: modified.id,
          });
        }
        latestTeams = latestTeams.map((team) =>
          team.id === modified.id ? modified : team,
        );
        await collection.utils.writeUpdate(modified);
      }
    },
  });

  async function refresh() {
    const access = await api.getProjectAccess(projectId);
    latestMeta = [
      {
        id: projectId,
        canManage: access.canManage,
        owner: access.owner,
        organizationName: access.organization?.name ?? null,
        organizationRole: access.organization?.role ?? null,
      },
    ];
    latestPeople = access.people;
    latestTeams = access.organization?.teams ?? [];
    await Promise.all([
      meta.utils.refetch({ throwOnError: true }),
      people.utils.refetch({ throwOnError: true }),
      teams.utils.refetch({ throwOnError: true }),
    ]);
    return access;
  }

  return {
    meta,
    people,
    teams,
    refresh,
    async setOrganizationRole(role: ProjectRole | null) {
      await meta
        .update(projectId, (draft) => {
          draft.organizationRole = role;
        })
        .when("settled");
    },
    async grantPerson(email: string, role: ProjectRole) {
      const normalized = email.trim().toLowerCase();
      const existing = people.toArray.find(
        (person) => person.email?.toLowerCase() === normalized,
      );
      if (existing) {
        await people
          .update(existing.id, (draft) => {
            draft.role = role;
          })
          .when("settled");
        return;
      }
      await people
        .insert({
          id: `optimistic:${crypto.randomUUID()}`,
          name: email.trim(),
          email: email.trim(),
          role,
        })
        .when("settled");
    },
    async setPersonRole(personId: string, role: ProjectRole) {
      await people
        .update(personId, (draft) => {
          draft.role = role;
        })
        .when("settled");
    },
    async removePerson(personId: string) {
      await people.delete(personId).when("settled");
    },
    async setTeamRole(teamId: string, role: ProjectRole | null) {
      await teams
        .update(teamId, (draft) => {
          draft.role = role;
        })
        .when("settled");
    },
    async cleanup() {
      await Promise.all([meta.cleanup(), people.cleanup(), teams.cleanup()]);
    },
  };
}

export function createShareLinksStore(projectId: string, api: ShareLinksApi) {
  const queryClient = createCollectionQueryClient();
  const pendingCreates = new Map<
    string,
    {
      recipientEmail?: string;
      resolve: (link: CreatedShareLink) => void;
    }
  >();

  const { collection: links } = createQueryCollection<ShareLinkRow>({
    queryClient,
    queryKey: ["project-share-links", projectId],
    queryFn: async () => (await api.listShareLinks(projectId)).links,
    getKey: (row) => row.id,
    onInsert: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        const tempId = mutation.modified.id;
        const pending = pendingCreates.get(tempId);
        pendingCreates.delete(tempId);
        const created = await api.createShareLink({
          projectId,
          role: mutation.modified.role,
          ...(pending?.recipientEmail
            ? { recipientEmail: pending.recipientEmail }
            : {}),
        });
        pending?.resolve(created);
        await collection.utils.writeInsert({
          id: created.id,
          role: created.role,
          createdAt: created.createdAt,
        });
      }
    },
    onDelete: async ({ transaction, collection }) => {
      for (const mutation of transaction.mutations) {
        await api.revokeShareLink({
          projectId,
          linkId: mutation.original.id,
        });
        await collection.utils.writeDelete(mutation.key);
      }
    },
  });

  return {
    links,
    async refresh() {
      await links.utils.refetch({ throwOnError: true });
    },
    async create(input: { role: ProjectRole; recipientEmail?: string }) {
      const tempId = `optimistic:${crypto.randomUUID()}`;
      let created: CreatedShareLink | undefined;
      pendingCreates.set(tempId, {
        recipientEmail: input.recipientEmail,
        resolve: (link) => {
          created = link;
        },
      });
      try {
        await links
          .insert({
            id: tempId,
            role: input.role,
            createdAt: new Date(),
          })
          .when("settled");
      } finally {
        pendingCreates.delete(tempId);
      }
      if (!created) throw new Error("Share link could not be created.");
      return created;
    },
    async revoke(linkId: string) {
      await links.delete(linkId).when("settled");
    },
    async cleanup() {
      await links.cleanup();
    },
  };
}
