import { revalidate, useLocation, type RouteDefinition } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { createMemo, createSignal, For, Show } from "solid-js";

import { AppShell } from "#/components/app-shell";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { GitRemoteForm } from "#/features/git/git-remote-form";
import { importGitProject } from "#/features/projects/git";
import { ProjectImportForm } from "#/features/projects/import-form";
import {
  addProject,
  changeProject,
  loadProjects,
  loadRecentProjects,
  type ProjectAction,
} from "#/features/projects/load";
import { ProjectsSidebar } from "#/features/projects/projects-sidebar";

export const route = {
  preload: ({ location }) =>
    void loadProjects(
      location.pathname + location.search,
      new URLSearchParams(location.search).get("cursor"),
    ),
} satisfies RouteDefinition;

export default function Projects() {
  useHead({ tag: "title", props: { children: "Projects | Texfolia" } });
  const location = useLocation();

  const [creating, setCreating] = createSignal(false);
  const [error, setError] = createSignal("");
  const [renaming, setRenaming] = createSignal<string>();
  const [tagging, setTagging] = createSignal<string>();
  const [changing, setChanging] = createSignal(false);
  const [gitOpen, setGitOpen] = createSignal(false);
  const [importing, setImporting] = createSignal(false);
  const [gitError, setGitError] = createSignal("");

  const trashed = () =>
    new URLSearchParams(location.search).get("view") === "trash";
  const cursor = () => new URLSearchParams(location.search).get("cursor");
  const data = createMemo(() =>
    loadProjects(location.pathname + location.search, cursor()),
  );

  async function submitProject(name: string) {
    if (!name.trim() || creating()) return;
    setCreating(true);
    setError("");
    try {
      const id = await addProject(name, crypto.randomUUID());
      window.location.assign(`/project/${id}`);
    } catch {
      setError("Could not create the project. Try again.");
    } finally {
      setCreating(false);
    }
  }

  async function runAction(action: ProjectAction) {
    if (changing()) return;
    setChanging(true);
    setError("");
    try {
      const id = await changeProject(action);
      if (id) {
        window.location.assign(`/project/${id}`);
      } else {
        setRenaming(undefined);
        setTagging(undefined);
        await revalidate([loadProjects.key, loadRecentProjects.key]);
      }
    } catch {
      setError("Could not update the project. Try again.");
    } finally {
      setChanging(false);
    }
  }

  async function importRepository(remote: string, name: string) {
    if (importing()) return;
    setImporting(true);
    setGitError("");
    try {
      const { projectId } = await importGitProject(name, remote);
      window.location.assign(`/project/${projectId}`);
    } catch (cause) {
      setGitError(
        cause instanceof Error
          ? cause.message
          : "The Git repository could not be imported.",
      );
    } finally {
      setImporting(false);
    }
  }

  return (
    <AppShell sidebar={<ProjectsSidebar />} class="overflow-y-auto">
      <div class="mx-auto w-full max-w-3xl px-6 py-12">
        <h1 class="mb-6 text-3xl font-semibold tracking-tight">
          {trashed() ? "Trash" : "Projects"}
        </h1>
        <Show when={!trashed()}>
          <form
            class="mb-6 flex items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submitProject(
                String(new FormData(event.currentTarget).get("name") ?? ""),
              );
            }}
          >
            <Field class="grid flex-1 gap-2">
              <FieldLabel>Project name</FieldLabel>
              <Input class="input" name="name" required />
            </Field>
            <Button
              variant="outline"
              class="primary"
              type="submit"
              disabled={creating()}
            >
              New project
            </Button>
          </form>
          <ProjectImportForm />
          <Dialog
            open={gitOpen()}
            onOpenChange={(open) => {
              if (!importing()) setGitOpen(open);
            }}
          >
            <DialogTrigger class="secondary mb-5 ml-2">
              Import Git repository
            </DialogTrigger>
            <DialogBackdrop />
            <DialogContent class="border-control bg-background text-foreground rounded-xl border p-5 shadow-xl">
              <DialogTitle class="mb-4 text-xl font-semibold">
                Import Git repository
              </DialogTitle>
              <Show when={gitOpen()}>
                <GitRemoteForm
                  mode="import"
                  path="/projects"
                  pending={importing()}
                  onSubmit={importRepository}
                />
              </Show>
              <Show when={gitError()}>
                <p role="alert" class="mt-2">
                  {gitError()}
                </p>
              </Show>
              <DialogClose class="secondary mt-4" disabled={importing()}>
                Cancel
              </DialogClose>
            </DialogContent>
          </Dialog>
        </Show>
        <Show when={error()}>
          {(message) => <p role="alert">{message()}</p>}
        </Show>
        <ul class="divide-divider border-border bg-background text-foreground divide-y rounded-lg border">
          <For
            each={data()?.projects}
            fallback={<li class="p-4">No projects yet.</li>}
          >
            {(project) => (
              <li class="grid gap-3 p-4">
                <Show
                  when={renaming() === project.id}
                  fallback={
                    <div class="flex flex-wrap items-center justify-between gap-3">
                      <Show
                        when={!trashed()}
                        fallback={<span>{project.name}</span>}
                      >
                        <a class="underline" href={`/project/${project.id}`}>
                          {project.name}
                        </a>
                      </Show>
                      <div class="flex gap-2">
                        <Show
                          when={!trashed()}
                          fallback={
                            <Button
                              variant="outline"
                              class="secondary"
                              disabled={changing()}
                              onClick={() =>
                                runAction({
                                  type: "restore",
                                  projectId: project.id,
                                })
                              }
                            >
                              Restore
                            </Button>
                          }
                        >
                          <Button
                            variant="outline"
                            class="secondary"
                            disabled={changing()}
                            onClick={() => setTagging(project.id)}
                          >
                            Edit tags
                          </Button>
                          <Button
                            variant="outline"
                            class="secondary"
                            disabled={changing()}
                            onClick={() =>
                              runAction({
                                type: "duplicate",
                                projectId: project.id,
                              })
                            }
                          >
                            Duplicate
                          </Button>
                          <Show when={project.canManage}>
                            <Button
                              variant="outline"
                              class="secondary"
                              disabled={changing()}
                              onClick={() => setRenaming(project.id)}
                            >
                              Rename
                            </Button>
                            <Button
                              variant="outline"
                              class="secondary"
                              disabled={changing()}
                              onClick={() =>
                                runAction({
                                  type: "trash",
                                  projectId: project.id,
                                })
                              }
                            >
                              Move to trash
                            </Button>
                          </Show>
                        </Show>
                      </div>
                    </div>
                  }
                >
                  <form
                    class="flex flex-wrap items-end gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void runAction({
                        type: "rename",
                        projectId: project.id,
                        name: String(
                          new FormData(event.currentTarget).get("name") ?? "",
                        ),
                      });
                    }}
                  >
                    <Field class="grid flex-1 gap-2">
                      <FieldLabel>New project name</FieldLabel>
                      <Input
                        class="input"
                        name="name"
                        defaultValue={project.name}
                        required
                      />
                    </Field>
                    <Button
                      variant="outline"
                      class="primary"
                      type="submit"
                      disabled={changing()}
                    >
                      Save name
                    </Button>
                    <Button
                      variant="outline"
                      class="secondary"
                      disabled={changing()}
                      onClick={() => setRenaming(undefined)}
                    >
                      Cancel
                    </Button>
                  </form>
                </Show>
                <Show when={!trashed()}>
                  <Show
                    when={tagging() === project.id}
                    fallback={
                      <Show when={project.tags.length}>
                        <ul
                          class="flex flex-wrap gap-2 text-sm"
                          aria-label="Project tags"
                        >
                          <For each={project.tags}>
                            {(tag) => (
                              <li class="bg-muted rounded px-2 py-1">{tag}</li>
                            )}
                          </For>
                        </ul>
                      </Show>
                    }
                  >
                    <form
                      class="flex flex-wrap items-end gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const tags = String(
                          new FormData(event.currentTarget).get("tags") ?? "",
                        );
                        void runAction({
                          type: "tag",
                          projectId: project.id,
                          tags: tags
                            .split(",")
                            .map((tag) => tag.trim())
                            .filter(Boolean),
                        });
                      }}
                    >
                      <Field class="grid flex-1 gap-2">
                        <FieldLabel>Tags, separated by commas</FieldLabel>
                        <Input
                          class="input"
                          name="tags"
                          defaultValue={project.tags.join(", ")}
                        />
                      </Field>
                      <Button
                        variant="outline"
                        class="primary"
                        type="submit"
                        disabled={changing()}
                      >
                        Save tags
                      </Button>
                      <Button
                        variant="outline"
                        class="secondary"
                        disabled={changing()}
                        onClick={() => setTagging(undefined)}
                      >
                        Cancel
                      </Button>
                    </form>
                  </Show>
                </Show>
              </li>
            )}
          </For>
        </ul>
        <Show when={data()?.nextCursor}>
          {(next) => (
            <a
              class="mt-4 block underline"
              href={`/projects?${new URLSearchParams({ cursor: next() })}`}
            >
              Next page
            </a>
          )}
        </Show>
      </div>
    </AppShell>
  );
}
