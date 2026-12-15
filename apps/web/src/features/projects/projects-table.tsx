import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Copy,
  Ellipsis,
  PencilLine,
  RotateCcw,
  Tags,
  Trash2,
} from "@lucide/solid";
import type { JSX } from "@solidjs/web";
import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  functionalUpdate,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  type SortingState,
} from "@tanstack/table-core";
import { storeReactivityBindings } from "@tanstack/table-core/store-reactivity-bindings";
import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/solid/avatar";
import {
  createDialogController,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/solid/field";
import {
  createMenuController,
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import {
  createContext,
  createSignal,
  For,
  Match,
  onSettled,
  Show,
  Switch,
  useContext,
} from "solid-js";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import type {
  ProjectAction,
  ProjectPerson,
  ProjectRow,
} from "~/features/projects/load";
import { ProjectCover } from "~/features/projects/project-cover";
import { createTable, renderTemplate } from "~/lib/table";

import { tagChipStyle } from "./tag-colors";

import styles from "~/styles/project-cards.module.css";

const features = tableFeatures({
  coreReactivityFeature: storeReactivityBindings(),
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { text: sortFn_text, datetime: sortFn_datetime },
  columnFilteringFeature,
  globalFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
});

const helper = createColumnHelper<typeof features, ProjectRow>();

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join("") || "?"
  );
}

const shownPeople = 4;

// A steady color per person, mixed toward the page so it suits either theme.
function tint(id: string) {
  let hash = 0x811c9dc5;
  for (const char of id)
    hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  const hue = (hash >>> 0) % 360;
  return {
    background: `color-mix(in oklab, oklch(0.75 0.14 ${hue}) 45%, var(--ui-background))`,
    color: `color-mix(in oklab, oklch(0.5 0.14 ${hue}) 75%, var(--ui-foreground))`,
  };
}

function People(props: { people: ProjectPerson[] }) {
  const extra = () => props.people.length - shownPeople;
  return (
    <div
      class="flex items-center"
      role="img"
      aria-label={props.people.map((person) => person.name).join(", ")}
    >
      <For each={props.people.slice(0, shownPeople)}>
        {(person) => (
          <Avatar
            class="ring-background -ms-1.5 size-7 rounded-full ring-2 first:ms-0"
            style={tint(person.id)}
            title={person.name}
          >
            <Show when={person.image}>
              {(src) => <AvatarImage src={src()} alt="" />}
            </Show>
            <AvatarFallback class="text-[11px] font-semibold">
              {initials(person.name)}
            </AvatarFallback>
          </Avatar>
        )}
      </For>
      <Show when={extra() > 0}>
        <span class="bg-muted text-muted-foreground ring-background -ms-1.5 flex size-7 items-center justify-center rounded-full text-[11px] font-medium ring-2">
          +{extra()}
        </span>
      </Show>
    </div>
  );
}

const dayMs = 24 * 60 * 60 * 1000;

/** "Just now", "3 hours ago", "Yesterday", then a date. */
function formatChanged(date: Date, now: number) {
  const elapsed = now - date.getTime();
  const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (elapsed < 60_000) return "Just now";
  if (elapsed < 60 * 60_000)
    return relative.format(-Math.floor(elapsed / 60_000), "minute");
  if (elapsed < dayMs)
    return relative.format(-Math.floor(elapsed / (60 * 60_000)), "hour");
  if (elapsed < 7 * dayMs)
    return relative.format(-Math.floor(elapsed / dayMs), "day");
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
  }).format(date);
}

type ProjectsTableEnv = {
  trashed: () => boolean;
  busy: () => boolean;
  now: () => number | undefined;
  menu: ReturnType<typeof createMenuController<ProjectRow>>;
  onAction: (action: ProjectAction) => Promise<boolean>;
};

const ProjectsTableContext = createContext<ProjectsTableEnv>();

function useEnv() {
  const env = useContext(ProjectsTableContext);
  if (!env) throw new Error("Project cells must render inside ProjectsTable.");
  return env;
}

function NameCell(props: { project: ProjectRow }) {
  const env = useEnv();
  return (
    <div class="flex min-w-0 flex-col gap-1">
      <Show
        when={!env.trashed()}
        fallback={
          <span class="truncate font-medium">{props.project.name}</span>
        }
      >
        <a
          href={`/project/${props.project.id}`}
          class="truncate font-medium no-underline after:absolute after:inset-0 hover:underline focus-visible:outline-none"
        >
          {props.project.name}
        </a>
      </Show>
      <Show when={props.project.tags.length}>
        <ul class="flex flex-wrap gap-1" aria-label="Tags">
          <For each={props.project.tags}>
            {(tag) => (
              <li
                class="text-foreground rounded-md px-1.5 py-0.5 text-xs"
                style={tagChipStyle(tag.color)}
              >
                {tag.name}
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}

function ChangedHeader() {
  const env = useEnv();
  return <span>{env.trashed() ? "Deleted" : "Last modified"}</span>;
}

function ChangedCell(props: { date: Date }) {
  const env = useEnv();
  return (
    <time
      class="text-muted-foreground whitespace-nowrap"
      datetime={props.date.toISOString()}
    >
      {env.now() === undefined ? "" : formatChanged(props.date, env.now()!)}
    </time>
  );
}

function ActionsCell(props: { project: ProjectRow }) {
  const env = useEnv();
  return (
    <div class="relative z-10 flex justify-end">
      <Show
        when={!env.trashed()}
        fallback={
          <Button
            variant="outline"
            size="sm"
            disabled={env.busy()}
            onClick={() =>
              env.onAction({ type: "restore", projectId: props.project.id })
            }
          >
            <RotateCcw aria-hidden="true" />
            Restore
          </Button>
        }
      >
        <MenuTrigger
          controller={env.menu}
          payload={props.project}
          aria-label={`Actions for ${props.project.name}`}
          disabled={env.busy()}
          render={(triggerProps) => (
            <Button {...triggerProps} variant="ghost" size="icon-sm">
              <Ellipsis aria-hidden="true" />
            </Button>
          )}
        />
      </Show>
    </div>
  );
}

const columns = helper.columns([
  helper.accessor("name", {
    header: "Name",
    sortFn: "text",
    cell: (context) => <NameCell project={context.row.original} />,
  }),
  helper.display({
    id: "people",
    header: "People",
    enableSorting: false,
    cell: (context) => <People people={context.row.original.people} />,
  }),
  helper.accessor("changedAt", {
    header: () => <ChangedHeader />,
    sortFn: "datetime",
    sortDescFirst: true,
    cell: (context) => <ChangedCell date={context.getValue()} />,
  }),
  helper.display({
    id: "actions",
    header: () => <span class="sr-only">Actions</span>,
    enableSorting: false,
    cell: (context) => <ActionsCell project={context.row.original} />,
  }),
]);

const columnClass: Record<string, string> = {
  name: "w-full",
  people: "hidden sm:table-cell",
  changedAt: "hidden md:table-cell",
  actions: "w-12",
};

export function ProjectsTable(props: {
  cards: boolean;
  projects: ProjectRow[];
  trashed: boolean;
  search: string;
  busy: boolean;
  onAction: (action: ProjectAction) => Promise<boolean>;
}) {
  const [sorting, setSorting] = createSignal<SortingState>([]);
  // Relative times depend on the viewer's clock and zone, so they render
  // after hydration rather than on the server.
  const [now, setNow] = createSignal<number>();
  onSettled(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  });

  const menu = createMenuController<ProjectRow>();
  const rename = createDialogController<ProjectRow>();
  const tags = createDialogController<ProjectRow>();

  const table = createTable(() => ({
    features,
    columns,
    data: props.projects,
    getRowId: (row) => row.id,
    state: { sorting: sorting(), globalFilter: props.search },
    onSortingChange: (updater) =>
      setSorting(functionalUpdate(updater, sorting())),
    getColumnCanGlobalFilter: (column) => column.id === "name",
    globalFilterFn: (row, _columnId, value: string) => {
      const query = value.trim().toLowerCase();
      const project = row.original;
      return (
        project.name.toLowerCase().includes(query) ||
        project.tags.some((tag) => tag.name.toLowerCase().includes(query))
      );
    },
  }));

  function act(action: ProjectAction, close: () => void) {
    void props.onAction(action).then((done) => {
      if (done) close();
    });
  }

  return (
    <ProjectsTableContext
      value={{
        trashed: () => props.trashed,
        busy: () => props.busy,
        now,
        menu,
        onAction: (action) => props.onAction(action),
      }}
    >
      <Show
        when={props.cards}
        fallback={
          <table class="w-full border-separate border-spacing-0 text-[length:var(--ui-font-size)]">
            <thead>
              <For each={table().getHeaderGroups()}>
                {(group) => (
                  <tr>
                    <For each={group.headers}>
                      {(header) => {
                        const column = header.column;
                        const label = (): JSX.Element =>
                          renderTemplate(
                            column.columnDef.header,
                            header.getContext(),
                          );
                        return (
                          <th
                            scope="col"
                            class={[
                              "bg-background border-border text-muted-foreground sticky top-0 z-20 h-9 border-b px-3 text-start text-xs font-medium whitespace-nowrap first:ps-4 last:pe-4",
                              columnClass[column.id] ?? "",
                            ]}
                            aria-sort={
                              column.getIsSorted() === "asc"
                                ? "ascending"
                                : column.getIsSorted() === "desc"
                                  ? "descending"
                                  : undefined
                            }
                          >
                            <Show when={column.getCanSort()} fallback={label()}>
                              <button
                                type="button"
                                class="hover:text-foreground -ms-1 inline-flex items-center gap-1 rounded px-1 py-0.5"
                                onClick={() => column.toggleSorting()}
                              >
                                {label()}
                                <Switch>
                                  <Match when={column.getIsSorted() === "asc"}>
                                    <ArrowUp
                                      aria-hidden="true"
                                      class="size-3.5"
                                    />
                                  </Match>
                                  <Match when={column.getIsSorted() === "desc"}>
                                    <ArrowDown
                                      aria-hidden="true"
                                      class="size-3.5"
                                    />
                                  </Match>
                                </Switch>
                              </button>
                            </Show>
                          </th>
                        );
                      }}
                    </For>
                  </tr>
                )}
              </For>
            </thead>
            <tbody>
              <For each={table().getRowModel().rows} keyed={(row) => row.id}>
                {(row) => (
                  <tr class="group hover:bg-muted/60 relative">
                    <For each={row().getAllCells()}>
                      {(cell) => (
                        <td
                          class={[
                            "border-border border-b px-3 py-2 align-middle first:ps-4 last:pe-4",
                            columnClass[cell.column.id] ?? "",
                          ]}
                        >
                          {renderTemplate(
                            cell.column.columnDef.cell,
                            cell.getContext(),
                          )}
                        </td>
                      )}
                    </For>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        }
      >
        <ul class={styles.cards} aria-label="Project cards">
          <For each={table().getRowModel().rows} keyed={(row) => row.id}>
            {(row) => (
              <li>
                <ProjectCover id={row().original.id} />
                <div class="flex items-center justify-between gap-2 px-3 pt-2.5 pb-2">
                  <NameCell project={row().original} />
                  <ActionsCell project={row().original} />
                </div>
                <div class="mt-auto flex items-center justify-between gap-2 px-3 pb-3 text-xs">
                  <ChangedCell date={row().original.changedAt} />
                  <People people={row().original.people} />
                </div>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={!table().getRowModel().rows.length}>
        <p class="text-muted-foreground px-6 py-16 text-center text-sm">
          {props.search.trim()
            ? "No projects match your search."
            : props.trashed
              ? "Trash is empty."
              : "No projects yet. Create one to get started."}
        </p>
      </Show>

      <Menu
        controller={menu}
        onAction={(value) => {
          const project = menu.getPayload();
          if (!project) return;
          switch (value) {
            case "open":
              window.location.assign(`/project/${project.id}`);
              break;
            case "rename":
              void rename.open({ payload: project });
              break;
            case "tags":
              void tags.open({ payload: project });
              break;
            case "duplicate":
              void props.onAction({ type: "duplicate", projectId: project.id });
              break;
            case "trash":
              void props.onAction({ type: "trash", projectId: project.id });
              break;
          }
        }}
      >
        <MenuContent<ProjectRow> align="end" class="min-w-48">
          {(state) => (
            <>
              <MenuItem value="open">
                <MenuItemIcon>
                  <ArrowUpRight aria-hidden="true" />
                </MenuItemIcon>
                Open
              </MenuItem>
              <Show when={state.payload?.canManage}>
                <MenuItem value="rename">
                  <MenuItemIcon>
                    <PencilLine aria-hidden="true" />
                  </MenuItemIcon>
                  Rename…
                </MenuItem>
              </Show>
              <MenuItem value="tags">
                <MenuItemIcon>
                  <Tags aria-hidden="true" />
                </MenuItemIcon>
                Edit tags…
              </MenuItem>
              <MenuItem value="duplicate">
                <MenuItemIcon>
                  <Copy aria-hidden="true" />
                </MenuItemIcon>
                Duplicate
              </MenuItem>
              <Show when={state.payload?.canManage}>
                <MenuSeparator />
                <MenuItem value="trash" class="text-destructive">
                  <MenuItemIcon>
                    <Trash2 aria-hidden="true" />
                  </MenuItemIcon>
                  Move to trash
                </MenuItem>
              </Show>
            </>
          )}
        </MenuContent>
      </Menu>

      <Dialog controller={rename}>
        <DialogBackdrop />
        <DialogContent<ProjectRow> class="w-[min(26rem,calc(100%-2rem))]">
          {(state) => (
            <form
              class="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                const project = state.payload;
                const name = String(
                  new FormData(event.currentTarget).get("name") ?? "",
                ).trim();
                if (project && name)
                  act({ type: "rename", projectId: project.id, name }, () =>
                    rename.close(),
                  );
              }}
            >
              <DialogTitle class="text-lg font-semibold">
                Rename project
              </DialogTitle>
              <Field class="grid gap-2">
                <FieldLabel>Name</FieldLabel>
                <Input
                  name="name"
                  defaultValue={state.payload?.name}
                  required
                  autofocus
                />
              </Field>
              <div class="flex justify-end gap-2">
                <DialogClose
                  render={(closeProps) => (
                    <Button {...closeProps} variant="outline">
                      Cancel
                    </Button>
                  )}
                />
                <Button type="submit" disabled={props.busy}>
                  Save
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog controller={tags}>
        <DialogBackdrop />
        <DialogContent<ProjectRow> class="w-[min(26rem,calc(100%-2rem))]">
          {(state) => (
            <form
              class="grid gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                const project = state.payload;
                if (!project) return;
                const value = String(
                  new FormData(event.currentTarget).get("tags") ?? "",
                );
                act(
                  {
                    type: "tag",
                    projectId: project.id,
                    tags: value
                      .split(",")
                      .map((tag) => tag.trim())
                      .filter(Boolean),
                  },
                  () => tags.close(),
                );
              }}
            >
              <DialogTitle class="text-lg font-semibold">Edit tags</DialogTitle>
              <Field class="grid gap-2">
                <FieldLabel>Tags</FieldLabel>
                <Input
                  name="tags"
                  defaultValue={state.payload?.tags
                    .map((tag) => tag.name)
                    .join(", ")}
                  autofocus
                />
                <FieldDescription class="text-muted-foreground text-xs">
                  Separate tags with commas. Only you see your tags.
                </FieldDescription>
              </Field>
              <div class="flex justify-end gap-2">
                <DialogClose
                  render={(closeProps) => (
                    <Button {...closeProps} variant="outline">
                      Cancel
                    </Button>
                  )}
                />
                <Button type="submit" disabled={props.busy}>
                  Save
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </ProjectsTableContext>
  );
}
