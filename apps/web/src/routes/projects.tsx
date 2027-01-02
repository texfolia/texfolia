import {
  Cancel01Icon,
  Delete02Icon,
  FolderOpenIcon,
  GridViewIcon,
  ListViewIcon,
  MoreHorizontalIcon,
  PlusSignIcon,
} from "@hugeicons/core-free-icons";
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getCookie } from "@tanstack/react-start/server";
import { cn } from "cn";
import { type FormEvent, useState } from "react";
import * as v from "valibot";

import { ConfirmDialog } from "#components/confirm-dialog.tsx";
import { LocalDate } from "#components/local-date.tsx";
import { Message, Notice } from "#components/message.tsx";
import { NewProjectDialog } from "#components/new-project-dialog.tsx";
import { OpenSidebarButton } from "#components/open-sidebar-button.tsx";
import { OptionSelect } from "#components/option-select.tsx";
import { ProjectPdfThumbnail } from "#components/project-thumbnail.tsx";
import { ProjectsSidebar } from "#components/projects-sidebar.tsx";
import { SearchInput } from "#components/search-input.tsx";
import { Alert, AlertDescription } from "#components/ui/alert.tsx";
import { Avatar, AvatarFallback } from "#components/ui/avatar.tsx";
import { Badge } from "#components/ui/badge.tsx";
import { Button } from "#components/ui/button.tsx";
import { Card, CardContent } from "#components/ui/card.tsx";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
} from "#components/ui/dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu.tsx";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty.tsx";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field.tsx";
import { Icon } from "#components/ui/icon.tsx";
import { Input } from "#components/ui/input.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "#components/ui/segmented-control.tsx";
import { SidebarInset, SidebarProvider } from "#components/ui/sidebar.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#components/ui/table.tsx";
import { ToggleGroup } from "#components/ui/toggle-group.tsx";
import { Toggle } from "#components/ui/toggle.tsx";
import { authClient } from "#lib/auth-client.ts";
import { initialsOf } from "#lib/initials.ts";
import {
  changeProject,
  copyProject,
  navigationQuery,
  type ProjectChange,
  projectsKey,
  projectsQuery,
  templatesQuery,
} from "#lib/projects/projects.functions.ts";
import { requestErrorMessage } from "#lib/request-error.ts";
import { requireSignIn } from "#lib/require-sign-in.ts";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";
import { useLastShown } from "#lib/use-last-shown.ts";

export const Route = createFileRoute("/projects")({
  validateSearch: v.object({
    view: v.optional(v.fallback(v.literal("trash"), "trash")),
  }),
  beforeLoad: ({ context, location }) => requireSignIn({ context, location }),
  loaderDeps: ({ search }) => ({ view: search.view ?? ("all" as const) }),
  loader: {
    // Waits for the list as it now is. A cached one would change once shown.
    staleReloadMode: "blocking",
    handler: ({ context: { queryClient }, deps }) =>
      Promise.all([
        queryClient.fetchQuery(projectsQuery(deps.view)),
        queryClient.ensureQueryData(templatesQuery),
        queryClient.ensureQueryData(navigationQuery),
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
      // Invalidating skips a list that is loading for the first time, and it may
      // have been read before this change.
      const loading = queryClient
        .getQueryCache()
        .findAll({ queryKey: projectsKey, type: "inactive" });
      await Promise.allSettled(loading.map(({ promise }) => promise));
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
  return (
    <SidebarProvider className="h-svh">
      <ProjectsSidebar />
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
        {/* Filters belong to one list, so the other one starts without them. */}
        <ProjectList key={trashed ? "trash" : "all"} trashed={trashed} />
      </SidebarInset>
    </SidebarProvider>
  );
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
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-8 md:py-7">
          <div className="mx-auto flex max-w-6xl flex-col gap-5">
            <header className="flex flex-wrap items-center gap-3">
              <OpenSidebarButton label="Open projects navigation" />
              <h1 className="text-xl font-semibold tracking-tight">
                {trashed ? "Trash" : "Projects"}
              </h1>
              <div className="ms-auto flex flex-wrap items-center gap-2">
                <div className="w-60">
                  <SearchInput
                    type="search"
                    value={search}
                    onValueChange={setSearch}
                    aria-label="Search projects"
                    placeholder="Search projects…"
                  />
                </div>
                {!trashed && (
                  <Button onClick={() => setCreating(true)}>
                    <Icon icon={PlusSignIcon} />
                    <span>New project</span>
                  </Button>
                )}
                <AccountMenu />
              </div>
            </header>

            {trashed && (
              <Notice variant="info">
                Projects in the trash are permanently deleted after 30 days.
              </Notice>
            )}
            {!trashed && (
              <div className="flex flex-wrap items-center gap-2.5">
                <SegmentedControl
                  size="sm"
                  aria-label="Filter by owner"
                  value={owner}
                  onValueChange={(next) => setOwner(next ?? "all")}
                >
                  <SegmentedControlItem value="all">All</SegmentedControlItem>
                  <SegmentedControlItem value="mine">
                    Owned by me
                  </SegmentedControlItem>
                  <SegmentedControlItem value="shared">
                    Shared with me
                  </SegmentedControlItem>
                </SegmentedControl>
                {/* Keeps its place while there is nothing to clear. */}
                <Button
                  variant="ghost"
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
                    aria-label="Sort projects"
                    options={sorts}
                    value={sort}
                    onValueChange={setSort}
                  />
                  <ToggleGroup
                    aria-label="View layout"
                    value={[layout]}
                    onValueChange={([next]) => {
                      if (next !== "list" && next !== "grid") return;
                      setLayout(next);
                      document.cookie = `${layoutCookie}=${next}; path=/; max-age=31536000; samesite=lax`;
                    }}
                  >
                    <Toggle size="sm" value="list" aria-label="List view">
                      <Icon icon={ListViewIcon} />
                    </Toggle>
                    <Toggle size="sm" value="grid" aria-label="Card view">
                      <Icon icon={GridViewIcon} />
                    </Toggle>
                  </ToggleGroup>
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
      </div>

      {/* Over the page, because the project it is about can be anywhere on it. */}
      {failure && (
        <div className="pointer-events-none fixed inset-x-4 bottom-4 z-40 flex justify-center">
          <div className="bg-background pointer-events-auto flex max-w-md items-center gap-2 rounded-lg shadow-lg">
            <Alert variant="error">
              <div className="flex items-center gap-2">
                <AlertDescription>
                  {requestErrorMessage(
                    failure,
                    "The project could not be changed. Try again.",
                  )}
                </AlertDescription>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Dismiss"
                  onClick={() => {
                    change.reset();
                    copy.reset();
                  }}
                >
                  <Icon icon={Cancel01Icon} />
                </Button>
              </div>
            </Alert>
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
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" aria-label={user.email}>
            <Avatar className="size-4">
              <AvatarFallback>{initialsOf(name)}</AvatarFallback>
            </Avatar>
            <span className="max-w-40 truncate">{name}</span>
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem
          value="account"
          render={<Link to="/settings/account" />}
        >
          Account settings
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem value="sign-out" onSelect={signOut}>
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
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
    <Empty>
      <EmptyMedia variant="icon">
        {trashed ? (
          <Icon icon={Delete02Icon} />
        ) : (
          <Icon icon={FolderOpenIcon} />
        )}
      </EmptyMedia>
      <EmptyHeader>
        <EmptyTitle>
          <h3>{title}</h3>
        </EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {!trashed && !filtered && (
        <EmptyContent>
          <Button onClick={onCreate}>
            <Icon icon={PlusSignIcon} />
            <span>Create your first project</span>
          </Button>
        </EmptyContent>
      )}
    </Empty>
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
    <li className="bg-card ring-foreground/10 flex min-w-0 flex-col justify-between rounded-xl p-4 ring-1">
      {latestBuildId && (
        <Link
          to="/project/$projectId"
          params={{ projectId: id }}
          className="border-border bg-muted mb-3 block aspect-4/3 overflow-hidden border"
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
          <Badge variant="secondary">{name}</Badge>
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
        size="sm"
        variant="outline"
        onClick={() => onChange({ action: "restore", projectId: project.id })}
      >
        Restore
      </Button>
      <Button
        size="sm"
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
    <Card>
      <CardContent className="p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              {!actions.trashed && <TableHead>Tags</TableHead>}
              <TableHead>Role</TableHead>
              <TableHead>Last modified</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {projects.map((project) => (
              <TableRow key={project.id}>
                <TableCell>
                  <ProjectName project={project} trashed={actions.trashed} />
                </TableCell>
                {!actions.trashed && (
                  <TableCell>
                    <Tags project={project} />
                  </TableCell>
                )}
                <TableCell className="text-muted-foreground capitalize">
                  {project.role}
                </TableCell>
                <TableCell className="text-muted-foreground tabular-nums">
                  <LocalDate value={project.updatedAt} />
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1.5">
                    {actions.trashed && (
                      <TrashActions project={project} {...actions} />
                    )}
                    <ProjectMenu project={project} {...actions} />
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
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
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Actions for ${project.name}`}
          >
            <Icon icon={MoreHorizontalIcon} />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        {trashed ? (
          <>
            <DropdownMenuItem
              value="restore"
              onSelect={() => onChange({ action: "restore", projectId })}
            >
              Restore
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              value="delete"
              variant="destructive"
              onSelect={() => onDelete(project)}
            >
              Delete forever
            </DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuItem
              value="open"
              render={<Link to="/project/$projectId" params={{ projectId }} />}
            >
              Open
            </DropdownMenuItem>
            {canManage && (
              <DropdownMenuItem
                value="rename"
                onSelect={() => onEdit({ project, field: "name" })}
              >
                Rename…
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              value="tags"
              onSelect={() => onEdit({ project, field: "tags" })}
            >
              Edit tags…
            </DropdownMenuItem>
            <DropdownMenuItem
              value="duplicate"
              onSelect={() => onCopy(projectId)}
            >
              Duplicate
            </DropdownMenuItem>
            <DropdownMenuItem
              value="export"
              render={<a href={`/api/export/${projectId}`} download />}
            >
              Download ZIP
            </DropdownMenuItem>
            {canManage && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  value="trash"
                  variant="destructive"
                  onSelect={() => onChange({ action: "trash", projectId })}
                >
                  Move to trash
                </DropdownMenuItem>
              </>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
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
    <Dialog
      open={editing !== null}
      onOpenChange={(open) => {
        if (open) return;
        change.reset();
        onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{renames ? "Rename project" : "Edit tags"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="contents">
          <DialogPanel className="flex flex-col gap-4">
            <Field>
              <FieldLabel>{renames ? "Name" : "Tags"}</FieldLabel>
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
                  <FieldDescription>
                    Separate tags with commas.
                  </FieldDescription>
                </>
              )}
            </Field>
            <Message variant="error">
              {change.isError &&
                requestErrorMessage(
                  change.error,
                  "The project could not be changed. Try again.",
                )}
            </Message>
          </DialogPanel>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={change.isPending}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
