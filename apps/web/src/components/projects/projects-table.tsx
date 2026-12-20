import { FileText } from "@lucide/solid";
import { useNavigate } from "@solidjs/router";
import {
  createDialogController,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Field, FieldDescription, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import type { ProjectAction, ProjectRow } from "~/data/load-project";
import {
  groupByRecency,
  type ProjectSort,
} from "~/lib/projects/project-filters";

import { ProjectCover } from "./project-cover";
import {
  ActionsCell,
  ChangedCell,
  NameCell,
  People,
  ProjectsTableContext,
} from "./projects-table-cells";

import styles from "./projects-table.module.css";
import buttonStyles from "~/components/ui/button.module.css";

const columnClass = {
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
  const navigate = useNavigate();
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

  const rows = createMemo(() => {
    const query = props.search.trim().toLowerCase();
    const filtered = query
      ? props.projects.filter(
          (project) =>
            project.name.toLowerCase().includes(query) ||
            project.tags.some((tag) => tag.name.toLowerCase().includes(query)),
        )
      : props.projects;
    return [...filtered].sort((a, b) =>
      props.sort === "name"
        ? a.name.localeCompare(b.name)
        : b.changedAt.getTime() - a.changedAt.getTime(),
    );
  });
  const groups = createMemo(() => {
    const list = rows();
    const time = now();
    if (props.sort !== "modified" || props.trashed || time === undefined)
      return [{ id: "all", label: "", rows: list }];
    return groupByRecency(list, (project) => project.changedAt, time);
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
              navigate(`/project/${project.id}`);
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
                    <For each={group().rows} keyed={(project) => project.id}>
                      {(project) => (
                        <tr class={styles.row}>
                          <td class={columnClass.name}>
                            <div class="flex min-w-0 items-center gap-3">
                              <span class={styles.fileIcon} aria-hidden="true">
                                <FileText />
                              </span>
                              <NameCell project={project()} />
                            </div>
                          </td>
                          <td class={columnClass.people}>
                            <People people={project().people} />
                          </td>
                          <td class={columnClass.changedAt}>
                            <ChangedCell date={project().changedAt} />
                          </td>
                          <td class={columnClass.actions}>
                            <ActionsCell project={project()} />
                          </td>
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
            <For each={rows()} keyed={(project) => project.id}>
              {(project) => (
                <li class={styles.card}>
                  <ProjectCover id={project().id} />
                  <div class="grid grid-cols-1 gap-1.5 pt-3">
                    <div class={styles.cardTitle}>
                      <NameCell project={project()} />
                      <ActionsCell project={project()} />
                    </div>
                    <div class="flex min-h-6 items-center justify-between gap-2">
                      <ChangedCell date={project().changedAt} />
                      <People people={project().people} />
                    </div>
                  </div>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
      <Show when={!rows().length}>
        <div class="mx-auto flex max-w-sm flex-col items-center gap-2 py-20 text-center">
          <span class={styles.emptyIcon} aria-hidden="true">
            <FileText />
          </span>
          <p class="m-0 text-base font-semibold wrap-anywhere">
            {props.search.trim()
              ? `No projects match “${props.search.trim()}”`
              : props.filtered
                ? "No projects match these filters"
                : props.trashed
                  ? "Trash is empty"
                  : "No projects yet"}
          </p>
          <p class="text-muted-foreground m-0 mb-2 text-sm leading-relaxed text-balance">
            {props.search.trim() || props.filtered
              ? "Try another search, or clear the filters."
              : props.trashed
                ? "Projects you move to the trash show up here."
                : "Choose New project to start from scratch, upload .tex files, or import a Git repository."}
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
                  data-variant="outline"
                  data-size="default"
                  class={buttonStyles.button}
                >
                  Cancel
                </DialogClose>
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
                  data-variant="outline"
                  data-size="default"
                  class={buttonStyles.button}
                >
                  Cancel
                </DialogClose>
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
