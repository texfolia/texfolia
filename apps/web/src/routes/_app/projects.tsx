import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import {
  FolderOpen,
  LayoutGrid,
  List,
  MoreHorizontal,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { type FormEvent, useState } from "react";
import * as v from "valibot";

import { authClient } from "#lib/auth-client.ts";
import { MobileNavTrigger } from "#lib/components/app-shell.tsx";
import { LocalDate } from "#lib/components/local-date.tsx";
import { NewProjectDialog } from "#lib/components/projects/new-project-dialog.tsx";
import { ProjectPdfThumbnail } from "#lib/components/projects/project-pdf-thumbnail.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import * as Avatar from "#lib/components/ui/avatar.tsx";
import { Badge } from "#lib/components/ui/badge.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import { cn } from "#lib/components/ui/cn.ts";
import { ConfirmDialog } from "#lib/components/ui/confirm-dialog.tsx";
import * as Dialog from "#lib/components/ui/dialog.tsx";
import * as Empty from "#lib/components/ui/empty.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import * as Frame from "#lib/components/ui/frame.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import * as Menu from "#lib/components/ui/menu.tsx";
import { OptionSelect } from "#lib/components/ui/option-select.tsx";
import * as SegmentedControl from "#lib/components/ui/segmented-control.tsx";
import * as Table from "#lib/components/ui/table.tsx";
import * as Toggle from "#lib/components/ui/toggle.tsx";
import { initialsOf } from "#lib/initials.ts";
import {
  changeProject,
  copyProject,
  type ProjectChange,
  projectsKey,
  projectsQuery,
  templatesQuery,
} from "#lib/projects/projects.functions.ts";
import { requestErrorMessage } from "#lib/request-error.ts";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";
import { useLastShown } from "#lib/use-last-shown.ts";

export const Route = createFileRoute("/_app/projects")({
  validateSearch: v.object({
    view: v.optional(v.fallback(v.literal("trash"), "trash")),
  }),
  loaderDeps: ({ search }) => ({ view: search.view ?? ("all" as const) }),
  loader: {
    // Waits for the list as it now is. A cached one would change once shown.
    staleReloadMode: "blocking",
    handler: ({ context: { queryClient }, deps }) =>
      Promise.all([
        queryClient.fetchQuery(projectsQuery(deps.view)),
        queryClient.ensureQueryData(templatesQuery),
      ]),
  },
  head: () => ({ meta: [{ title: "Projects | Texfolia" }] }),
  component: ProjectsPage,
});

type Project = Awaited<
  ReturnType<NonNullable<ReturnType<typeof projectsQuery>["queryFn"]>>
>[number];

type Layout = "list" | "grid";

/** A cookie, so that the server renders the layout that was chosen. */
const layoutCookie = "texfolia-projects-layout";
const savedLayout = createIsomorphicFn()
  .server((): Layout => (getCookie(layoutCookie) === "list" ? "list" : "grid"))
  .client((): Layout =>
    document.cookie.split("; ").includes(`${layoutCookie}=list`)
      ? "list"
      : "grid",
  );

const sorts = [
  { value: "modified", label: "Last modified" },
  { value: "name", label: "Name" },
];

/** Changes a project, then shows every list of projects as it now is. */
function useProjectChange(onSuccess?: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: ProjectChange) => changeProject({ data: change }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: projectsKey });
      onSuccess?.();
    },
  });
}

function useProjectCopy() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (projectId: string) => copyProject({ data: projectId }),
    onSuccess: async (projectId) => {
      await navigate({ to: "/project/$projectId", params: { projectId } });
      await queryClient.invalidateQueries({ queryKey: projectsKey });
    },
  });
}

function ProjectsPage() {
  const trashed = Route.useSearch().view === "trash";
  // Filters belong to one list, so the other one starts without them.
  return <ProjectList key={trashed ? "trash" : "all"} trashed={trashed} />;
}

function ProjectList({ trashed }: { trashed: boolean }) {
  const projects = useSuspenseQuery(
    projectsQuery(trashed ? "trash" : "all"),
  ).data;
  const [search, setSearch] = useState("");
  const [owner, setOwner] = useState("all");
  const [tag, setTag] = useState("all");
  const [sort, setSort] = useState("modified");
  const [layout, setLayout] = useState(savedLayout);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<{
    project: Project;
    field: "name" | "tags";
  } | null>(null);
  const [deleting, setDeleting] = useState<Project | null>(null);
  const shownDeleting = useLastShown(deleting);
  const change = useProjectChange();
  const copy = useProjectCopy();

  const tags = [
    ...new Set(projects.flatMap(({ tags }) => tags.map(({ name }) => name))),
  ].sort((a, b) => a.localeCompare(b));
  const tagOptions = [
    { value: "all", label: "All tags" },
    ...tags.map((name) => ({ value: `tag:${name}`, label: name })),
  ];
  // The chosen tag can disappear with the last project that had it.
  const shownTag = tagOptions.some(({ value }) => value === tag) ? tag : "all";
  const query = search.trim().toLowerCase();
  const shown = projects
    .filter(
      (project) =>
        (owner === "all" ||
          (owner === "mine") === (project.role === "owner")) &&
        (shownTag === "all" ||
          project.tags.some(({ name }) => `tag:${name}` === shownTag)) &&
        project.name.toLowerCase().includes(query),
    )
    .sort((a, b) =>
      sort === "name"
        ? a.name.localeCompare(b.name)
        : b.updatedAt.localeCompare(a.updatedAt),
    );

  const isFiltered = owner !== "all" || shownTag !== "all" || search !== "";
  const failure = change.error ?? copy.error;
  const actions = {
    trashed,
    onChange: change.mutate,
    onCopy: copy.mutate,
    onEdit: setEditing,
    onDelete: setDeleting,
  };

  return (
    <>
      <main className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-8 md:py-7">
          <div className="mx-auto flex max-w-6xl flex-col gap-5">
            <header className="flex flex-wrap items-center gap-3">
              <MobileNavTrigger />
              <h1 className="text-xl font-semibold tracking-tight">
                {trashed ? "Trash" : "Projects"}
              </h1>
              <div className="ms-auto flex flex-wrap items-center gap-2">
                <div className="w-60">
                  <Input
                    size="sm"
                    type="search"
                    clearable
                    value={search}
                    onValueChange={setSearch}
                    aria-label="Search projects"
                    placeholder="Search projects…"
                    leading={<Search aria-hidden="true" />}
                  />
                </div>
                {!trashed && (
                  <Button size="sm" onClick={() => setCreating(true)}>
                    <Plus aria-hidden="true" />
                    <span>New project</span>
                  </Button>
                )}
                <AccountMenu />
              </div>
            </header>

            {trashed && (
              <Alert.Notice variant="info">
                Projects in the trash are permanently deleted after 30 days.
              </Alert.Notice>
            )}
            {!trashed && (
              <div className="flex flex-wrap items-center gap-2.5">
                <SegmentedControl.Root
                  size="sm"
                  aria-label="Filter by owner"
                  value={owner}
                  onValueChange={(next) => setOwner(next ?? "all")}
                >
                  <SegmentedControl.Item value="all">All</SegmentedControl.Item>
                  <SegmentedControl.Item value="mine">
                    Owned by me
                  </SegmentedControl.Item>
                  <SegmentedControl.Item value="shared">
                    Shared with me
                  </SegmentedControl.Item>
                </SegmentedControl.Root>
                {/* Keeps its place while there is nothing to clear. */}
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Clear filters"
                  className={cn("sm:order-1", !isFiltered && "invisible")}
                  onClick={() => {
                    setOwner("all");
                    setTag("all");
                    setSearch("");
                  }}
                >
                  <span>
                    Clear<span className="max-sm:hidden"> filters</span>
                  </span>
                </Button>
                {tags.length > 0 && (
                  <OptionSelect
                    size="sm"
                    aria-label="Filter by tag"
                    options={tagOptions}
                    value={shownTag}
                    onValueChange={setTag}
                  />
                )}
                <div className="ms-auto flex items-center gap-2 sm:order-2">
                  <span
                    className="text-muted-foreground min-w-19 text-end text-xs tabular-nums"
                    aria-live="polite"
                  >
                    {shown.length} {shown.length === 1 ? "project" : "projects"}
                  </span>
                  <OptionSelect
                    size="sm"
                    aria-label="Sort projects"
                    options={sorts}
                    value={sort}
                    onValueChange={setSort}
                  />
                  <Toggle.Group
                    aria-label="View layout"
                    value={[layout]}
                    onValueChange={([next]) => {
                      if (next !== "list" && next !== "grid") return;
                      setLayout(next);
                      document.cookie = `${layoutCookie}=${next}; path=/; max-age=31536000; samesite=lax`;
                    }}
                  >
                    <Toggle.Root size="sm" value="list" aria-label="List view">
                      <List aria-hidden="true" />
                    </Toggle.Root>
                    <Toggle.Root size="sm" value="grid" aria-label="Card view">
                      <LayoutGrid aria-hidden="true" />
                    </Toggle.Root>
                  </Toggle.Group>
                </div>
              </div>
            )}

            {shown.length === 0 ? (
              <NoProjects
                trashed={trashed}
                filtered={projects.length > 0}
                onCreate={() => setCreating(true)}
              />
            ) : layout === "grid" ? (
              <ul
                aria-label="Project cards"
                className="grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3"
              >
                {shown.map((project) => (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    {...actions}
                  />
                ))}
              </ul>
            ) : (
              <ProjectTable projects={shown} {...actions} />
            )}
          </div>
        </div>
      </main>

      {/* Over the page, because the project it is about can be anywhere on it. */}
      {failure && (
        <div className="pointer-events-none fixed inset-x-4 bottom-4 z-40 flex justify-center">
          <div className="bg-background pointer-events-auto flex max-w-md items-center gap-2 rounded-lg shadow-lg">
            <Alert.Root variant="error" className="items-center">
              <div className="flex items-center gap-2">
                <Alert.Description>
                  {requestErrorMessage(
                    failure,
                    "The project could not be changed. Try again.",
                  )}
                </Alert.Description>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Dismiss"
                  onClick={() => {
                    change.reset();
                    copy.reset();
                  }}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            </Alert.Root>
          </div>
        </div>
      )}

      <NewProjectDialog open={creating} onOpenChange={setCreating} />
      <EditDialog editing={editing} onClose={() => setEditing(null)} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={`Delete ${shownDeleting?.name ?? "project"} forever?`}
        description="Its files, Git history, comments and PDFs are lost for everyone. This cannot be undone."
        action="Delete forever"
        onConfirm={() =>
          deleting &&
          change.mutate({ action: "delete", projectId: deleting.id })
        }
      />
    </>
  );
}

function AccountMenu() {
  const { user } = useSuspenseQuery(viewerQuery).data;
  if (!user) return null;

  const name = user.name || user.email;

  async function signOut() {
    const { error } = await authClient.signOut();
    if (!error) window.location.assign("/login");
  }

  return (
    <Menu.Root>
      <Menu.Trigger
        render={
          <Button variant="outline" size="sm" aria-label={user.email}>
            <Avatar.Root size="xs">
              <Avatar.Fallback>{initialsOf(name)}</Avatar.Fallback>
            </Avatar.Root>
            <span className="max-w-40 truncate">{name}</span>
          </Button>
        }
      />
      <Menu.Content align="end">
        <Menu.Item value="account" render={<Link to="/settings/account" />}>
          Account settings
        </Menu.Item>
        <Menu.Separator />
        <Menu.Item value="sign-out" onSelect={signOut}>
          Sign out
        </Menu.Item>
      </Menu.Content>
    </Menu.Root>
  );
}

function NoProjects({
  trashed,
  filtered,
  onCreate,
}: {
  trashed: boolean;
  filtered: boolean;
  onCreate: () => void;
}) {
  const [title, description] = trashed
    ? [
        "Trash is empty",
        "Deleted projects appear here before permanent removal.",
      ]
    : filtered
      ? ["No projects found", "No project matches these filters."]
      : [
          "No projects yet",
          "Create your first LaTeX project or import an existing Git repository.",
        ];
  return (
    <Empty.Root>
      <Empty.Media>{trashed ? <Trash2 /> : <FolderOpen />}</Empty.Media>
      <Empty.Header>
        <Empty.Title>{title}</Empty.Title>
        <Empty.Description>{description}</Empty.Description>
      </Empty.Header>
      {!trashed && !filtered && (
        <Empty.Content>
          <Button size="sm" onClick={onCreate}>
            <Plus aria-hidden="true" />
            <span>Create your first project</span>
          </Button>
        </Empty.Content>
      )}
    </Empty.Root>
  );
}

type ProjectActions = {
  trashed: boolean;
  onChange: (change: ProjectChange) => void;
  onCopy: (projectId: string) => void;
  onEdit: (editing: { project: Project; field: "name" | "tags" }) => void;
  onDelete: (project: Project) => void;
};

function ProjectCard({
  project,
  ...actions
}: ProjectActions & { project: Project }) {
  const { id, role, latestBuildId, updatedAt } = project;
  return (
    <li className="border-border bg-card hover:border-input flex min-w-0 flex-col justify-between rounded-2xl border p-4 shadow-xs transition-colors">
      {latestBuildId && (
        <Link
          to="/project/$projectId"
          params={{ projectId: id }}
          className="border-border bg-muted mb-3 block aspect-4/3 overflow-hidden rounded-lg border"
        >
          <ProjectPdfThumbnail url={`/api/pdf/${id}/${latestBuildId}`} />
        </Link>
      )}
      <div className="flex min-w-0 items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <ProjectName project={project} trashed={actions.trashed} />
          <p className="text-muted-foreground mt-1 text-xs">
            Updated <LocalDate value={updatedAt} /> · {role}
          </p>
        </div>
        <ProjectMenu project={project} {...actions} />
      </div>
      {project.tags.length > 0 && (
        <div className="mt-2.5">
          <Tags project={project} />
        </div>
      )}
      {actions.trashed && (
        <div className="mt-3.5 flex items-center justify-between gap-2">
          <TrashActions project={project} {...actions} />
        </div>
      )}
    </li>
  );
}

/** Projects in the trash cannot be opened. */
function ProjectName({
  project: { id, name },
  trashed,
}: {
  project: Project;
  trashed: boolean;
}) {
  const className = "block truncate text-sm font-semibold";
  if (trashed) return <span className={className}>{name}</span>;
  return (
    <Link
      to="/project/$projectId"
      params={{ projectId: id }}
      className={`${className} hover:underline hover:underline-offset-3`}
    >
      {name}
    </Link>
  );
}

function Tags({ project: { tags } }: { project: Project }) {
  if (tags.length === 0) return null;
  return (
    <ul aria-label="Tags" className="flex list-none flex-wrap gap-1 p-0">
      {tags.map(({ name }) => (
        <li key={name}>
          <Badge variant="secondary" size="sm">
            {name}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

function TrashActions({
  project,
  onChange,
  onDelete,
}: Pick<ProjectActions, "onChange" | "onDelete"> & { project: Project }) {
  return (
    <>
      <Button
        size="xs"
        variant="outline"
        onClick={() => onChange({ action: "restore", projectId: project.id })}
      >
        Restore
      </Button>
      <Button
        size="xs"
        variant="destructive-outline"
        onClick={() => onDelete(project)}
      >
        Delete forever
      </Button>
    </>
  );
}

function ProjectTable({
  projects,
  ...actions
}: ProjectActions & { projects: Project[] }) {
  return (
    <Frame.Root>
      <Frame.Panel flush>
        <Table.Root flush>
          <Table.Header>
            <Table.Row>
              <Table.Head>Name</Table.Head>
              {!actions.trashed && <Table.Head>Tags</Table.Head>}
              <Table.Head>Role</Table.Head>
              <Table.Head>Last modified</Table.Head>
              <Table.Head className="text-right">
                <span className="sr-only">Actions</span>
              </Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {projects.map((project) => (
              <Table.Row key={project.id}>
                <Table.Cell>
                  <ProjectName project={project} trashed={actions.trashed} />
                </Table.Cell>
                {!actions.trashed && (
                  <Table.Cell>
                    <Tags project={project} />
                  </Table.Cell>
                )}
                <Table.Cell className="text-muted-foreground capitalize">
                  {project.role}
                </Table.Cell>
                <Table.Cell className="text-muted-foreground tabular-nums">
                  <LocalDate value={project.updatedAt} />
                </Table.Cell>
                <Table.Cell>
                  <div className="flex items-center justify-end gap-1.5">
                    {actions.trashed && (
                      <TrashActions project={project} {...actions} />
                    )}
                    <ProjectMenu project={project} {...actions} />
                  </div>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      </Frame.Panel>
    </Frame.Root>
  );
}

function ProjectMenu({
  project,
  trashed,
  onChange,
  onCopy,
  onEdit,
  onDelete,
}: ProjectActions & { project: Project }) {
  const { id: projectId, canManage } = project;
  return (
    <Menu.Root>
      <Menu.Trigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Actions for ${project.name}`}
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        }
      />
      <Menu.Content align="end">
        {trashed ? (
          <>
            <Menu.Item
              value="restore"
              onSelect={() => onChange({ action: "restore", projectId })}
            >
              Restore
            </Menu.Item>
            <Menu.Separator />
            <Menu.Item
              value="delete"
              variant="destructive"
              onSelect={() => onDelete(project)}
            >
              Delete forever
            </Menu.Item>
          </>
        ) : (
          <>
            <Menu.Item
              value="open"
              render={<Link to="/project/$projectId" params={{ projectId }} />}
            >
              Open
            </Menu.Item>
            {canManage && (
              <Menu.Item
                value="rename"
                onSelect={() => onEdit({ project, field: "name" })}
              >
                Rename…
              </Menu.Item>
            )}
            <Menu.Item
              value="tags"
              onSelect={() => onEdit({ project, field: "tags" })}
            >
              Edit tags…
            </Menu.Item>
            <Menu.Item value="duplicate" onSelect={() => onCopy(projectId)}>
              Duplicate
            </Menu.Item>
            <Menu.Item
              value="export"
              render={<a href={`/api/export/${projectId}`} download />}
            >
              Download ZIP
            </Menu.Item>
            {canManage && (
              <>
                <Menu.Separator />
                <Menu.Item
                  value="trash"
                  variant="destructive"
                  onSelect={() => onChange({ action: "trash", projectId })}
                >
                  Move to trash
                </Menu.Item>
              </>
            )}
          </>
        )}
      </Menu.Content>
    </Menu.Root>
  );
}

function EditDialog({
  editing,
  onClose,
}: {
  editing: { project: Project; field: "name" | "tags" } | null;
  onClose: () => void;
}) {
  const change = useProjectChange(onClose);
  const shown = useLastShown(editing);
  const project = shown?.project;
  const renames = shown?.field === "name";

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project) return;
    const text = String(new FormData(event.currentTarget).get("value"));
    change.mutate(
      renames
        ? { action: "rename", projectId: project.id, name: text }
        : {
            action: "tag",
            projectId: project.id,
            tags: text.split(",").filter((tag) => tag.trim()),
          },
    );
  }

  return (
    <Dialog.Root
      open={editing !== null}
      onOpenChange={(open) => {
        if (open) return;
        change.reset();
        onClose();
      }}
    >
      <Dialog.Backdrop />
      <Dialog.Content width="24rem">
        <Dialog.Header>
          <Dialog.Title>
            {renames ? "Rename project" : "Edit tags"}
          </Dialog.Title>
          <Dialog.Close aria-label="Close" />
        </Dialog.Header>
        <Dialog.Body>
          <form onSubmit={submit} className="flex flex-col gap-3.5">
            <Field.Root>
              <Field.Label>{renames ? "Name" : "Tags"}</Field.Label>
              {renames ? (
                <Input
                  name="value"
                  required
                  maxLength={160}
                  defaultValue={project?.name}
                />
              ) : (
                <>
                  <Input
                    name="value"
                    placeholder="research, latex"
                    defaultValue={project?.tags
                      .map(({ name }) => name)
                      .join(", ")}
                  />
                  <Field.Description>
                    Separate tags with commas.
                  </Field.Description>
                </>
              )}
            </Field.Root>
            <div className="flex items-start justify-end gap-2 pt-1">
              <Alert.Message variant="error">
                {change.isError &&
                  requestErrorMessage(
                    change.error,
                    "The project could not be changed. Try again.",
                  )}
              </Alert.Message>
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" loading={change.isPending}>
                Save
              </Button>
            </div>
          </form>
        </Dialog.Body>
      </Dialog.Content>
    </Dialog.Root>
  );
}
