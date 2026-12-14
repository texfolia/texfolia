import { LayoutGrid, List, Search, X } from "@lucide/solid";
import { revalidate, useLocation, type RouteDefinition } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { InputClear, InputGroup } from "@ui-sdk/solid/input";
import { createMemo, createSignal, Loading, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  SidebarProvider,
  SidebarInset,
  SidebarTrigger,
} from "~/components/ui/sidebar";
import {
  changeProject,
  loadProjects,
  loadRecentProjects,
  type ProjectAction,
} from "~/features/projects/load";
import { NewProjectDialog } from "~/features/projects/new-project-dialog";
import { trashRetentionDays } from "~/features/projects/project.schema";
import { ProjectsSidebar } from "~/features/projects/projects-sidebar";
import { ProjectsTable } from "~/features/projects/projects-table";

export const route = {
  preload: ({ location }) =>
    void loadProjects(
      location.pathname + location.search,
      new URLSearchParams(location.search).get("cursor"),
    ),
} satisfies RouteDefinition;

export default function Projects() {
  const location = useLocation();
  const trashed = () =>
    new URLSearchParams(location.search).get("view") === "trash";
  const cursor = () => new URLSearchParams(location.search).get("cursor");
  const data = createMemo(() =>
    loadProjects(location.pathname + location.search, cursor()),
  );
  useHead({
    tag: "title",
    props: {
      get children() {
        return `${trashed() ? "Trash" : "Projects"} | Texfolia`;
      },
    },
  });

  const [cards, setCards] = createSignal(true);
  const [search, setSearch] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");

  // Resolves true once the action is done and the list is fresh.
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
        <header class="flex flex-wrap items-center gap-2 px-3 pt-3 pb-3 md:px-4 md:pt-4">
          <SidebarTrigger />
          <h1 class="me-auto text-lg font-semibold tracking-tight">
            {trashed() ? "Trash" : "Projects"}
          </h1>
          <Field class="w-full max-md:order-last md:w-64 lg:w-72">
            <FieldLabel class="sr-only">Search projects</FieldLabel>
            <InputGroup>
              <Search aria-hidden="true" class="text-muted-foreground size-4" />
              <Input
                type="search"
                placeholder="Search projects"
                value={search()}
                onValueChange={(value) => setSearch(value)}
              />
              <InputClear aria-label="Clear search">
                <X aria-hidden="true" />
              </InputClear>
            </InputGroup>
          </Field>
          <Show when={!trashed()}>
            <div
              role="group"
              aria-label="Project layout"
              class="border-border flex rounded-md border p-0.5"
            >
              <Button
                variant={cards() ? "secondary" : "ghost"}
                size="icon-xs"
                aria-pressed={cards() ? "true" : "false"}
                aria-label="Card view"
                title="Card view"
                onClick={() => setCards(true)}
              >
                <LayoutGrid aria-hidden="true" />
              </Button>
              <Button
                variant={cards() ? "ghost" : "secondary"}
                size="icon-xs"
                aria-pressed={cards() ? "false" : "true"}
                aria-label="List view"
                title="List view"
                onClick={() => setCards(false)}
              >
                <List aria-hidden="true" />
              </Button>
            </div>
            <NewProjectDialog />
          </Show>
        </header>
        <Show when={trashed()}>
          <p class="text-muted-foreground px-4 pb-3 text-sm">
            Projects in the trash are deleted for good after{" "}
            {trashRetentionDays} days.
          </p>
        </Show>
        <Show when={error()}>
          {(message) => (
            <p role="alert" class="text-destructive px-4 pb-3 text-sm">
              {message()}
            </p>
          )}
        </Show>
        <div class="min-h-0 flex-1 overflow-y-auto">
          <Loading
            fallback={
              <p class="text-muted-foreground px-6 py-16 text-center text-sm">
                Loading projects…
              </p>
            }
          >
            <ProjectsTable
              cards={cards() && !trashed()}
              projects={data().projects}
              trashed={trashed()}
              search={search()}
              busy={busy()}
              onAction={runAction}
            />
            <Show when={data().nextCursor}>
              {(next) => (
                <div class="flex justify-center px-6 py-4">
                  <a
                    class="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
                    href={`/projects?${new URLSearchParams({ cursor: next() })}`}
                  >
                    Older projects
                  </a>
                </div>
              )}
            </Show>
          </Loading>
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
