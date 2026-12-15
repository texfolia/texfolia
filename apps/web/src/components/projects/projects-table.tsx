import {
  ArrowUpRight,
  Copy,
  Ellipsis,
  FileText,
  PencilLine,
  RotateCcw,
  Tags,
  Trash2,
} from "@lucide/solid";
import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createSortedRowModel,
  globalFilteringFeature,
  rowSortingFeature,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  type SortingState,
} from "@tanstack/table-core";
import { storeReactivityBindings } from "@tanstack/table-core/store-reactivity-bindings";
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
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import {
  createContext,
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
  useContext,
} from "solid-js";

import { ProjectCover } from "~/components/projects/project-cover";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { PersonAvatar } from "~/components/ui/person-avatar";
import type {
  ProjectAction,
  ProjectPerson,
  ProjectRow,
} from "~/data/projects/load";
import {
  groupByRecency,
  type ProjectSort,
} from "~/features/projects/project-filters";
import { tagChipStyle } from "~/features/projects/tag-colors";
import { createTable, renderTemplate } from "~/lib/table";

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

const shownPeople = 4;

function People(props: { people: ProjectPerson[] }) {
  const env = useEnv();
  const others = () =>
    props.people.filter((person) => person.id !== env.userId());
  const extra = () => others().length - shownPeople;
  return (
    <div
      class={styles.people}
      role="img"
      aria-label={others()
        .map((person) => person.name)
        .join(", ")}
      hidden={!others().length}
    >
      <For each={others().slice(0, shownPeople)} keyed={(person) => person.id}>
        {(person) => (
          <PersonAvatar
            id={person().id}
            name={person().name}
            image={person().image}
            class="size-6 text-[10px]"
          />
        )}
      </For>
      <Show when={extra() > 0}>
        <span class={styles.morePeople}>+{extra()}</span>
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
  userId: () => string | null;
  menuAction: (value: string, project: ProjectRow) => void;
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
    <div class={styles.name}>
      <Show
        when={!env.trashed()}
        fallback={<span class={styles.nameText}>{props.project.name}</span>}
      >
        <a href={`/project/${props.project.id}`} class={styles.nameLink}>
          {props.project.name}
        </a>
      </Show>
      <Show when={props.project.tags.length}>
        <ul class={styles.tags} aria-label="Tags">
          <For each={props.project.tags} keyed={(tag) => tag.name}>
            {(tag) => (
              <li class={styles.tag} style={tagChipStyle(tag().color)}>
                {tag().name}
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}

function ChangedCell(props: { date: Date }) {
  const env = useEnv();
  return (
    <time class={styles.changed} datetime={props.date.toISOString()}>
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
        <Menu
          onAction={(value) => env.menuAction(String(value), props.project)}
        >
          <MenuTrigger
            aria-label={`Actions for ${props.project.name}`}
            disabled={env.busy()}
            render={(triggerProps) => (
              <Button
                {...triggerProps}
                variant="ghost"
                size="icon-sm"
                class={styles.actions}
              >
                <Ellipsis aria-hidden="true" />
              </Button>
            )}
          />
          <MenuContent align="end" class="min-w-48">
            <MenuItem value="open">
              <MenuItemIcon>
                <ArrowUpRight aria-hidden="true" />
              </MenuItemIcon>
              Open
            </MenuItem>
            <Show when={props.project.canManage}>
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
            <Show when={props.project.canManage}>
              <MenuSeparator />
              <MenuItem
                value="trash"
                class="text-destructive"
                data-agent-confirm={`Moves ${props.project.name} to the trash`}
              >
                <MenuItemIcon>
                  <Trash2 aria-hidden="true" />
                </MenuItemIcon>
                Move to trash
              </MenuItem>
            </Show>
          </MenuContent>
        </Menu>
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
    header: "Last modified",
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
  name: styles.nameColumn!,
  people: styles.peopleColumn!,
  changedAt: styles.changedColumn!,
  actions: styles.actionsColumn!,
};

export function ProjectsTable(props: {
  cards: boolean;
  projects: ProjectRow[];
  sort: ProjectSort;
  filtered: boolean;
  trashed: boolean;
  search: string;
  busy: boolean;
  onAction: (action: ProjectAction) => Promise<boolean>;
  onClearFilters: () => void;
  userId: string | null;
}) {
  const sorting = (): SortingState =>
    props.sort === "name"
      ? [{ id: "name", desc: false }]
      : [{ id: "changedAt", desc: true }];
  // Relative times depend on the viewer's clock and zone, so they render
  // after hydration rather than on the server.
  const [now, setNow] = createSignal<number>();
  onSettled(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  });

  const rename = createDialogController<ProjectRow>();
  const tags = createDialogController<ProjectRow>();

  const table = createTable(() => ({
    features,
    columns,
    data: props.projects,
    getRowId: (row) => row.id,
    state: { sorting: sorting(), globalFilter: props.search },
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

  const rows = () => table().getRowModel().rows;
  const groups = createMemo(() => {
    const list = rows();
    const time = now();
    if (props.sort !== "modified" || props.trashed || time === undefined)
      return [{ id: "all", label: "", rows: list }];
    return groupByRecency(list, (row) => row.original.changedAt, time);
  });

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
        userId: () => props.userId,
        menuAction: (value, project) => {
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
        },
        onAction: (action) => props.onAction(action),
      }}
    >
      <Show
        when={props.cards}
        fallback={
          <Show when={rows().length}>
            <table class={styles.table}>
              <thead>
                <tr>
                  <th scope="col" class={columnClass.name}>
                    Name
                  </th>
                  <th scope="col" class={columnClass.people}>
                    People
                  </th>
                  <th scope="col" class={columnClass.changedAt}>
                    {props.trashed ? "Deleted" : "Last modified"}
                  </th>
                  <th scope="col" class={columnClass.actions}>
                    <span class="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <For each={groups()} keyed={(group) => group.id}>
                {(group) => (
                  <tbody>
                    <Show when={group().label}>
                      <tr class={styles.groupRow}>
                        <th scope="rowgroup" colspan={4}>
                          {group().label}
                        </th>
                      </tr>
                    </Show>
                    <For each={group().rows} keyed={(row) => row.id}>
                      {(row) => (
                        <tr class={styles.row}>
                          <For
                            each={row().getAllCells()}
                            keyed={(cell) => cell.id}
                          >
                            {(cell) => (
                              <td class={columnClass[cell().column.id] ?? ""}>
                                <Show
                                  when={cell().column.id === "name"}
                                  fallback={renderTemplate(
                                    cell().column.columnDef.cell,
                                    cell().getContext(),
                                  )}
                                >
                                  <div class={styles.nameRow}>
                                    <span
                                      class={styles.fileIcon}
                                      aria-hidden="true"
                                    >
                                      <FileText />
                                    </span>
                                    <NameCell project={row().original} />
                                  </div>
                                </Show>
                              </td>
                            )}
                          </For>
                        </tr>
                      )}
                    </For>
                  </tbody>
                )}
              </For>
            </table>
          </Show>
        }
      >
        <Show when={rows().length}>
          <ul class={styles.cards} aria-label="Project cards">
            <For each={rows()} keyed={(row) => row.id}>
              {(row) => (
                <li class={styles.card}>
                  <ProjectCover id={row().original.id} />
                  <div class={styles.cardBody}>
                    <div class={styles.cardTitle}>
                      <NameCell project={row().original} />
                      <ActionsCell project={row().original} />
                    </div>
                    <div class={styles.cardMeta}>
                      <ChangedCell date={row().original.changedAt} />
                      <People people={row().original.people} />
                    </div>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
      <Show when={!rows().length}>
        <div class={styles.emptyState}>
          <span class={styles.emptyIcon} aria-hidden="true">
            <FileText />
          </span>
          <p class={styles.emptyTitle}>
            {props.search.trim()
              ? `No projects match “${props.search.trim()}”`
              : props.filtered
                ? "No projects match these filters"
                : props.trashed
                  ? "Trash is empty"
                  : "No projects yet"}
          </p>
          <p class={styles.emptyHint}>
            {props.search.trim() || props.filtered
              ? "Try another search, or clear the filters."
              : props.trashed
                ? "Projects you move to the trash show up here."
                : "Create a blank project, upload your .tex files, or import a Git repository."}
          </p>
          <Show when={props.filtered && !props.trashed}>
            <Button variant="outline" size="sm" onClick={props.onClearFilters}>
              Clear filters
            </Button>
          </Show>
        </div>
      </Show>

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
