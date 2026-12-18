import { ArrowDownUp, LayoutGrid, List, Search, Tag, X } from "@lucide/solid";
import { revalidate, useLocation, type RouteDefinition } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input, InputClear, InputGroup } from "@ui-sdk/solid/input";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { Toggle, ToggleGroup, ToggleIcon } from "@ui-sdk/solid/toggle";
import {
  createMemo,
  createSignal,
  For,
  Loading,
  onSettled,
  Show,
} from "solid-js";

import { NewProjectDialog } from "~/components/projects/new-project-dialog";
import { ProjectsSidebar } from "~/components/projects/projects-sidebar";
import { ProjectsTable } from "~/components/projects/projects-table";
import { Button } from "~/components/ui/button";
import {
  SidebarProvider,
  SidebarInset,
  SidebarTrigger,
} from "~/components/ui/sidebar";
import { loadAccountId } from "~/data/auth/flows";
import {
  changeProject,
  loadProjects,
  loadRecentProjects,
  type ProjectAction,
} from "~/data/projects/load";
import {
  filterProjects,
  isFiltered,
  noFilters,
  projectTags,
  type OwnerFilter,
  type ProjectFilters,
  type ProjectSort,
} from "~/lib/projects/project-filters";
import { trashRetentionDays } from "~/lib/projects/project.schema";
import { tagChipStyle } from "~/lib/projects/tag-colors";

import styles from "~/components/projects/projects.module.css";

export const route = {
  preload: ({ location }) =>
    void loadProjects(
      location.pathname + location.search,
      new URLSearchParams(location.search).get("cursor"),
    ),
} satisfies RouteDefinition;

const viewKey = "texfolia:projects-view";
const owners: { value: OwnerFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "mine", label: "Owned by me" },
  { value: "shared", label: "Shared with me" },
];
const sorts: { value: ProjectSort; label: string }[] = [
  { value: "modified", label: "Last modified" },
  { value: "name", label: "Name" },
];

export default function Projects() {
  const location = useLocation();
  const trashed = () =>
    new URLSearchParams(location.search).get("view") === "trash";
  const cursor = () => new URLSearchParams(location.search).get("cursor");
  const data = createMemo(() =>
    loadProjects(location.pathname + location.search, cursor()),
  );
  const accountId = createMemo(() => loadAccountId());
  useHead({
    tag: "title",
    props: {
      get children() {
        return `${trashed() ? "Trash" : "Projects"} | Texfolia`;
      },
    },
  });

  const [view, setView] = createSignal<"grid" | "list">("grid");
  const [search, setSearch] = createSignal("");
  const [filters, setFilters] = createSignal<ProjectFilters>(noFilters);
  const [sort, setSort] = createSignal<ProjectSort>("modified");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");

  onSettled(() => {
    try {
      if (localStorage.getItem(viewKey) === "list") setView("list");
    } catch {
      // Blocked storage keeps the default grid.
    }
  });

  function changeView(next: "grid" | "list") {
    setView(next);
    try {
      localStorage.setItem(viewKey, next);
    } catch {
      // Blocked storage only forgets the choice.
    }
  }

  const tags = createMemo(() => projectTags(data().projects));
  const shown = createMemo(() =>
    filterProjects(data().projects, filters(), accountId()),
  );

  async function runAction(action: ProjectAction) {
    if (busy()) return false;
    setBusy(true);
    setError("");
    try {
      const id = await changeProject(action);
      if (id) {
        window.location.assign(`/project/${id}`);
        return true;
      }
      await revalidate([loadProjects.key, loadRecentProjects.key]);
      return true;
    } catch {
      setError("Could not update the project. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <SidebarProvider label="Projects" variant="inset">
      <ProjectsSidebar />
      <SidebarInset>
        <div class="min-h-0 flex-1 overflow-y-auto">
          <div class="mx-auto w-full max-w-[76rem] px-4 pb-16 text-[13px] md:px-8">
            <header class="flex flex-wrap items-center gap-x-3 gap-y-3 pt-5 pb-4 md:pt-8">
              <SidebarTrigger />
              <h1 class="me-auto text-[22px] leading-tight font-semibold tracking-[-0.01em]">
                {trashed() ? "Trash" : "Projects"}
              </h1>
              <Field class={styles.search}>
                <FieldLabel class="sr-only">Search projects</FieldLabel>
                <InputGroup>
                  <Search
                    aria-hidden="true"
                    class="text-muted-foreground size-4"
                  />
                  <Input
                    type="search"
                    placeholder="Search by name or tag"
                    value={search()}
                    onValueChange={(value) => setSearch(value)}
                  />
                  <InputClear aria-label="Clear search">
                    <X aria-hidden="true" />
                  </InputClear>
                </InputGroup>
              </Field>
              <Show when={!trashed()}>
                <NewProjectDialog />
              </Show>
            </header>
            <Show when={trashed()}>
              <p class={styles.note}>
                Projects in the trash are deleted for good after{" "}
                {trashRetentionDays} days.
              </p>
            </Show>
            <Show when={error()}>
              {(message) => (
                <p role="alert" class={styles.alert}>
                  {message()}
                </p>
              )}
            </Show>
            <Loading
              fallback={
                <p class="text-muted-foreground py-16 text-center text-[13px]">
                  Loading projects…
                </p>
              }
            >
              <Show when={!trashed()}>
                <div class={styles.toolbar}>
                  <SegmentedControl
                    aria-label="Owner"
                    class={styles.segmented}
                    value={filters().owner}
                    onValueChange={(value) => {
                      const owner = owners.find((item) => item.value === value);
                      if (owner)
                        setFilters((current) => ({
                          ...current,
                          owner: owner.value,
                        }));
                    }}
                  >
                    <SegmentedControlIndicator />
                    <For each={owners}>
                      {(owner) => (
                        <SegmentedControlItem value={owner.value}>
                          {owner.label}
                        </SegmentedControlItem>
                      )}
                    </For>
                  </SegmentedControl>
                  <Show when={tags().length > 0}>
                    <Select
                      multiple
                      placeholder="Tags"
                      value={[...filters().tags]}
                      items={tags().map((tag) => ({
                        value: tag.name,
                        label: tag.name,
                      }))}
                      onValueChange={(value) =>
                        setFilters((current) => ({
                          ...current,
                          tags: (value as string[] | null) ?? [],
                        }))
                      }
                    >
                      <SelectTrigger
                        aria-label="Filter by tag"
                        class={styles.filter}
                        data-active={filters().tags.length ? "" : undefined}
                      >
                        <Tag aria-hidden="true" />
                        <SelectValue>
                          {(state) =>
                            state.placeholder
                              ? "Tags"
                              : state.labels.length > 1
                                ? `${state.labels[0]} +${state.labels.length - 1}`
                                : state.label
                          }
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent class={styles.menu}>
                        <For each={tags()} keyed={(tag) => tag.name}>
                          {(tag) => (
                            <SelectItem value={tag().name}>
                              <span
                                class="size-2.5 shrink-0 rounded-full"
                                style={tagChipStyle(tag().color)}
                                aria-hidden="true"
                              />
                              <SelectItemText>{tag().name}</SelectItemText>
                              <SelectItemIndicator />
                            </SelectItem>
                          )}
                        </For>
                      </SelectContent>
                    </Select>
                  </Show>
                  <Show when={isFiltered(filters())}>
                    <Button
                      variant="ghost"
                      size="sm"
                      class="text-muted-foreground h-8 px-2 text-xs"
                      onClick={() => setFilters(noFilters)}
                    >
                      Clear filters
                    </Button>
                  </Show>
                  <p
                    class="text-muted-foreground ms-auto text-xs tabular-nums"
                    aria-live="polite"
                  >
                    {isFiltered(filters())
                      ? `${shown().length} of ${data().projects.length}`
                      : `${data().projects.length} ${data().projects.length === 1 ? "project" : "projects"}`}
                  </p>
                  <Select<ProjectSort>
                    value={sort()}
                    items={sorts}
                    onValueChange={(value) => {
                      if (value) setSort(value);
                    }}
                  >
                    <SelectTrigger aria-label="Sort by" class={styles.filter}>
                      <ArrowDownUp aria-hidden="true" />
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent class={styles.menu}>
                      <For each={sorts}>
                        {(item) => (
                          <SelectItem value={item.value}>
                            <SelectItemText>{item.label}</SelectItemText>
                            <SelectItemIndicator />
                          </SelectItem>
                        )}
                      </For>
                    </SelectContent>
                  </Select>
                  <ToggleGroup
                    aria-label="Layout"
                    class={styles.layout}
                    value={[view()]}
                    onValueChange={(values) => {
                      const next = values[0];
                      if (next === "grid" || next === "list") changeView(next);
                    }}
                  >
                    <Toggle value="grid" aria-label="Card view">
                      <ToggleIcon>
                        <LayoutGrid aria-hidden="true" />
                      </ToggleIcon>
                    </Toggle>
                    <Toggle value="list" aria-label="List view">
                      <ToggleIcon>
                        <List aria-hidden="true" />
                      </ToggleIcon>
                    </Toggle>
                  </ToggleGroup>
                </div>
              </Show>
              <ProjectsTable
                cards={view() === "grid" && !trashed()}
                projects={trashed() ? data().projects : shown()}
                sort={trashed() ? "modified" : sort()}
                filtered={isFiltered(filters())}
                trashed={trashed()}
                search={search()}
                busy={busy()}
                onAction={runAction}
                onClearFilters={() => setFilters(noFilters)}
                userId={accountId()}
              />
              <Show when={data().nextCursor}>
                {(next) => (
                  <div class="flex justify-center py-6">
                    <Button
                      variant="ghost"
                      size="sm"
                      render={(props) => (
                        <a
                          {...props}
                          href={`/projects?${new URLSearchParams({ cursor: next() })}`}
                        >
                          {props.children}
                        </a>
                      )}
                    >
                      Show older projects
                    </Button>
                  </div>
                )}
              </Show>
            </Loading>
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
