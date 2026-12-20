<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import {
    ArrowDownUp,
    GitBranch,
    LayoutGrid,
    List,
    Menu as MenuIcon,
    MoreHorizontal,
    Plus,
    Search,
    X,
  } from "@lucide/svelte";
  import {
    Dialog,
    DialogBackdrop,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
  } from "@ui-sdk/svelte/dialog";
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import { Input, InputClear, InputGroup } from "@ui-sdk/svelte/input";
  import {
    Menu,
    MenuContent,
    MenuItem,
    MenuSeparator,
    MenuTrigger,
  } from "@ui-sdk/svelte/menu";
  import {
    SegmentedControl,
    SegmentedControlIndicator,
    SegmentedControlItem,
  } from "@ui-sdk/svelte/segmented-control";
  import { Toggle, ToggleGroup, ToggleIcon } from "@ui-sdk/svelte/toggle";
  import { onMount } from "svelte";

  import { authClient } from "#lib/auth-client.ts";
  import ProjectPdfThumbnail from "#lib/components/projects/project-pdf-thumbnail.svelte";
  import ProjectsSidebar from "#lib/components/projects/projects-sidebar.svelte";
  import Button from "#lib/components/ui/button.svelte";

  import styles from "#lib/components/projects/projects.module.css";
  import sidebarStyles from "#lib/components/ui/sidebar.module.css";

  let { data, form } = $props();

  let search = $state("");
  let ownerFilter = $state<"all" | "mine" | "shared">("all");
  let sort = $state<"modified" | "name">("modified");
  let layoutView = $state<"list" | "grid">("grid");
  let mobileSidebarOpen = $state(false);
  let newDialogOpen = $state(false);
  let newMode = $state<"template" | "upload" | "git">("template");
  let renamingProject = $state<{ id: string; name: string } | null>(null);
  let renameDraft = $state("");
  let taggingProject = $state<{ id: string; name: string } | null>(null);
  let tagsDraft = $state("");

  onMount(() => {
    const saved = localStorage.getItem("texfolia:projects-view");
    if (saved === "list" || saved === "grid") layoutView = saved;
  });

  function setLayoutView(next: "list" | "grid") {
    layoutView = next;
    localStorage.setItem("texfolia:projects-view", next);
  }

  let pendingAction = $state<Promise<void> | null>(null);

  async function postProjectAction(action: string, projectId: string) {
    const body = new FormData();
    body.append("projectId", projectId);
    const task = fetch(`?/${action}`, { method: "POST", body })
      .then(() => invalidateAll())
      .finally(() => {
        if (pendingAction === task) pendingAction = null;
      });
    pendingAction = task;
    await task;
  }

  $effect(() => {
    void data.view;
    if (pendingAction) {
      pendingAction.then(() => invalidateAll());
    }
  });

  const trashed = $derived(data.view === "trash");

  const filteredProjects = $derived.by(() => {
    const q = search.trim().toLowerCase();
    const list = data.projects.filter((p) => {
      if (ownerFilter === "mine" && p.role !== "owner") return false;
      if (ownerFilter === "shared" && p.role === "owner") return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
  });

  async function signOut() {
    const result = await authClient.signOut();
    if (!result.error) window.location.assign("/login");
  }

  function formatDate(d: string | Date) {
    return new Date(d).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }
</script>

<svelte:head>
  <title>{trashed ? "Trash" : "Projects"} | Texfolia</title>
</svelte:head>

<div class={sidebarStyles.provider} data-variant="inset">
  <ProjectsSidebar
    view={data.view === "trash" ? "trash" : "all"}
    recentProjects={data.projects.map((p) => ({ id: p.id, name: p.name }))}
    userName={data.userName}
    bind:mobileOpen={mobileSidebarOpen}
  />

  <main class={sidebarStyles.inset}>
    <div class="min-h-0 flex-1 overflow-y-auto px-4 py-5 md:px-8 md:py-6">
      <div class="mx-auto max-w-6xl">
        <header class="mb-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            aria-label="Open projects navigation"
            class="{sidebarStyles.trigger} size-8"
            onclick={() => {
              mobileSidebarOpen = true;
            }}
          >
            <MenuIcon aria-hidden="true" class={sidebarStyles.triggerIcon} />
          </button>

          <h1 class="text-xl font-semibold tracking-tight">
            {trashed ? "Trash" : "Projects"}
          </h1>

          <div class="ms-auto flex items-center gap-2">
            <Menu>
              <MenuTrigger
                aria-label={data.userEmail}
                class="border-border hover:bg-hover rounded-md border px-2 py-1 text-sm"
              >
                {data.userName}
              </MenuTrigger>
              <MenuContent align="end">
                <MenuItem value="sign-out" onSelect={signOut}>Sign out</MenuItem
                >
              </MenuContent>
            </Menu>
          </div>

          <div class="ms-auto flex flex-wrap items-center gap-2">
            <Field class={styles.search}>
              <FieldLabel class="sr-only">Search projects</FieldLabel>
              <InputGroup>
                <Search
                  class="text-muted-foreground ms-2.5 size-3.5 shrink-0"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  placeholder="Search projects…"
                  value={search}
                  oninput={(e) => {
                    search = e.currentTarget.value;
                  }}
                />
                {#if search}
                  <InputClear
                    aria-label="Clear search"
                    onclick={() => {
                      search = "";
                    }}
                  >
                    <X aria-hidden="true" class="size-3.5" />
                  </InputClear>
                {/if}
              </InputGroup>
            </Field>

            {#if !trashed}
              <Button
                type="button"
                onclick={() => {
                  newDialogOpen = true;
                }}
              >
                <Plus class="size-4" aria-hidden="true" />
                <span>New project</span>
              </Button>
            {/if}
          </div>
        </header>

        {#if trashed}
          <p class={styles.note}>
            Projects in the trash are deleted for good after 30 days.
          </p>
        {/if}

        {#if form?.error}
          <p role="alert" class={styles.alert}>{form.error}</p>
        {/if}

        {#if !trashed}
          <div class={styles.toolbar}>
            <SegmentedControl
              aria-label="Owner"
              class={styles.segmented}
              value={ownerFilter}
              onValueChange={(value) => {
                if (value === "all" || value === "mine" || value === "shared") {
                  ownerFilter = value;
                }
              }}
            >
              <SegmentedControlIndicator />
              <SegmentedControlItem value="all">All</SegmentedControlItem>
              <SegmentedControlItem value="mine"
                >Owned by me</SegmentedControlItem
              >
              <SegmentedControlItem value="shared">
                Shared with me
              </SegmentedControlItem>
            </SegmentedControl>

            {#if ownerFilter !== "all" || search}
              <Button
                variant="ghost"
                size="sm"
                class="text-muted-foreground h-8 px-2 text-xs"
                onclick={() => {
                  ownerFilter = "all";
                  search = "";
                }}
              >
                Clear filters
              </Button>
            {/if}

            <p
              class="text-muted-foreground ms-auto text-xs tabular-nums"
              aria-live="polite"
            >
              {filteredProjects.length}
              {filteredProjects.length === 1 ? "project" : "projects"}
            </p>

            <label class="flex items-center gap-1.5 text-xs">
              <ArrowDownUp
                class="text-muted-foreground size-3.5"
                aria-hidden="true"
              />
              <select
                aria-label="Sort projects"
                bind:value={sort}
                class="border-border bg-background h-8 rounded-md border px-2 text-xs"
              >
                <option value="modified">Last modified</option>
                <option value="name">Name</option>
              </select>
            </label>

            <ToggleGroup
              aria-label="View layout"
              class={styles.layout}
              value={[layoutView]}
              onValueChange={(vals) => {
                const next = vals[0];
                if (next === "list" || next === "grid") setLayoutView(next);
              }}
            >
              <Toggle value="list" aria-label="List view">
                <ToggleIcon><List aria-hidden="true" /></ToggleIcon>
              </Toggle>
              <Toggle value="grid" aria-label="Card view">
                <ToggleIcon><LayoutGrid aria-hidden="true" /></ToggleIcon>
              </Toggle>
            </ToggleGroup>
          </div>
        {/if}

        {#if filteredProjects.length === 0}
          <div
            class="border-border flex flex-col items-center justify-center rounded-xl border border-dashed py-16 text-center"
          >
            <p class="text-sm font-medium">
              {trashed ? "Trash is empty" : "No projects found"}
            </p>
            <p class="text-muted-foreground mt-1 text-xs">
              {trashed
                ? "Deleted projects appear here before permanent removal."
                : "Create your first LaTeX project or import one from Git."}
            </p>
          </div>
        {:else if layoutView === "grid"}
          <ul
            aria-label="Project cards"
            class="grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3"
          >
            {#each filteredProjects as item (item.id)}
              <li
                class="border-border bg-card hover:border-ring flex min-w-0 flex-col justify-between rounded-xl border p-4 transition-colors"
              >
                {#if item.latestBuildId}
                  <a
                    href="/project/{item.id}"
                    class="border-border bg-muted/40 mb-3 block aspect-[4/3] overflow-hidden rounded-lg border"
                  >
                    <ProjectPdfThumbnail
                      url={`/api/pdf/${item.id}/${item.latestBuildId}`}
                    />
                  </a>
                {/if}
                <div class="flex min-w-0 items-start justify-between gap-2">
                  <div class="min-w-0 flex-1">
                    <a
                      href="/project/{item.id}"
                      class="block truncate text-sm font-semibold hover:underline"
                    >
                      {item.name}
                    </a>
                    <p class="text-muted-foreground mt-1 text-xs">
                      Updated {formatDate(item.updatedAt)} · {item.role}
                    </p>
                  </div>
                  {#if !trashed}
                    <Menu>
                      <MenuTrigger
                        aria-label="Actions for {item.name}"
                        class="text-muted-foreground hover:bg-hover hover:text-foreground grid size-7 shrink-0 place-items-center rounded"
                      >
                        <MoreHorizontal class="size-4" aria-hidden="true" />
                      </MenuTrigger>
                      <MenuContent align="end" class="w-44">
                        <MenuItem
                          value="open"
                          onSelect={() => {
                            window.location.href = `/project/${item.id}`;
                          }}
                        >
                          Open
                        </MenuItem>
                        <MenuItem
                          value="rename"
                          onSelect={() => {
                            renamingProject = { id: item.id, name: item.name };
                            renameDraft = item.name;
                          }}
                        >
                          Rename…
                        </MenuItem>
                        <MenuItem
                          value="tags"
                          onSelect={() => {
                            taggingProject = { id: item.id, name: item.name };
                            tagsDraft = item.tags.map((t) => t.name).join(", ");
                          }}
                        >
                          Edit tags…
                        </MenuItem>
                        <MenuItem
                          value="duplicate"
                          onSelect={() =>
                            postProjectAction("duplicate", item.id)}
                        >
                          Duplicate
                        </MenuItem>
                        <MenuSeparator />
                        <MenuItem
                          value="trash"
                          class="text-destructive"
                          onSelect={() => postProjectAction("trash", item.id)}
                        >
                          Move to trash
                        </MenuItem>
                      </MenuContent>
                    </Menu>
                  {/if}
                </div>
                {#if item.tags.length > 0}
                  <ul
                    aria-label="Tags"
                    class="mt-2.5 flex list-none flex-wrap gap-1 p-0"
                  >
                    {#each item.tags as t (t.name)}
                      <li
                        class="bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[11px]"
                      >
                        {t.name}
                      </li>
                    {/each}
                  </ul>
                {/if}
                {#if trashed}
                  <div class="mt-4 flex items-center justify-between gap-2">
                    <Button
                      size="xs"
                      variant="outline"
                      onclick={() => postProjectAction("restore", item.id)}
                    >
                      Restore
                    </Button>
                    <form method="POST" action="?/delete">
                      <input type="hidden" name="projectId" value={item.id} />
                      <Button type="submit" size="xs" variant="ghost">
                        Delete forever
                      </Button>
                    </form>
                  </div>
                {/if}
              </li>
            {/each}
          </ul>
        {:else}
          <div class="border-border overflow-hidden rounded-lg border">
            <table class="w-full border-collapse text-left text-[13px]">
              <thead>
                <tr
                  class="border-border text-muted-foreground border-b text-xs"
                >
                  <th class="px-3 py-2 font-medium">Name</th>
                  <th class="hidden px-3 py-2 font-medium sm:table-cell"
                    >Role</th
                  >
                  <th class="px-3 py-2 font-medium">Last modified</th>
                  <th class="w-10 px-3 py-2 text-right font-medium">
                    <span class="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-border divide-y">
                {#each filteredProjects as item (item.id)}
                  <tr class="hover:bg-hover transition-colors">
                    <td class="px-3 py-2.5 font-medium">
                      <a
                        href="/project/{item.id}"
                        class="block truncate hover:underline"
                      >
                        {item.name}
                      </a>
                    </td>
                    <td
                      class="text-muted-foreground hidden px-3 py-2.5 capitalize sm:table-cell"
                    >
                      {item.role}
                    </td>
                    <td class="text-muted-foreground px-3 py-2.5 tabular-nums">
                      {formatDate(item.updatedAt)}
                    </td>
                    <td class="px-3 py-2.5 text-right">
                      {#if trashed}
                        <Button
                          size="xs"
                          variant="outline"
                          onclick={() => postProjectAction("restore", item.id)}
                          >Restore</Button
                        >
                      {/if}
                      <Menu>
                        <MenuTrigger
                          aria-label="Actions for {item.name}"
                          class="text-muted-foreground hover:bg-hover hover:text-foreground grid size-7 place-items-center rounded"
                        >
                          <MoreHorizontal class="size-4" aria-hidden="true" />
                        </MenuTrigger>
                        <MenuContent align="end" class="w-44">
                          <MenuItem
                            value="open"
                            onSelect={() => {
                              window.location.href = `/project/${item.id}`;
                            }}
                          >
                            Open
                          </MenuItem>
                          {#if !trashed}
                            <MenuItem
                              value="rename"
                              onSelect={() => {
                                renamingProject = {
                                  id: item.id,
                                  name: item.name,
                                };
                                renameDraft = item.name;
                              }}
                            >
                              Rename…
                            </MenuItem>
                            <MenuItem
                              value="tags"
                              onSelect={() => {
                                taggingProject = {
                                  id: item.id,
                                  name: item.name,
                                };
                                tagsDraft = item.tags
                                  .map((t) => t.name)
                                  .join(", ");
                              }}
                            >
                              Edit tags…
                            </MenuItem>
                            <MenuItem
                              value="duplicate"
                              onSelect={() =>
                                postProjectAction("duplicate", item.id)}
                            >
                              Duplicate
                            </MenuItem>
                            <MenuSeparator />
                            <MenuItem
                              value="trash"
                              class="text-destructive"
                              onSelect={() =>
                                postProjectAction("trash", item.id)}
                            >
                              Move to trash
                            </MenuItem>
                          {:else}
                            <MenuItem
                              value="delete"
                              class="text-destructive"
                              onSelect={() =>
                                postProjectAction("delete", item.id)}
                            >
                              Delete forever
                            </MenuItem>
                          {/if}
                        </MenuContent>
                      </Menu>
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </div>
    </div>
  </main>
</div>

<Dialog
  open={newDialogOpen}
  onOpenChange={(open) => {
    newDialogOpen = open;
  }}
>
  <DialogBackdrop class="fixed inset-0 z-50 bg-black/50" />
  <DialogContent
    class="border-border bg-popover text-popover-foreground fixed inset-0 z-50 m-auto h-fit w-[min(30rem,calc(100vw-2rem))] rounded-xl border p-5 shadow-2xl"
  >
    <div class="flex items-start justify-between gap-4">
      <div>
        <DialogTitle class="text-base font-semibold">New project</DialogTitle>
        <DialogDescription class="text-muted-foreground mt-0.5 text-xs">
          Start from a LaTeX template or clone an existing Git repository.
        </DialogDescription>
      </div>
      <DialogClose
        aria-label="Close"
        class="text-muted-foreground hover:bg-hover hover:text-foreground grid size-7 place-items-center rounded-md"
      >
        <X class="size-4" aria-hidden="true" />
      </DialogClose>
    </div>

    <div class="mt-4">
      <SegmentedControl
        aria-label="Creation mode"
        value={newMode}
        onValueChange={(v) => {
          if (v === "template" || v === "upload" || v === "git") newMode = v;
        }}
      >
        <SegmentedControlIndicator />
        <SegmentedControlItem value="template">Template</SegmentedControlItem>
        <SegmentedControlItem value="upload">Upload</SegmentedControlItem>
        <SegmentedControlItem value="git">
          <GitBranch class="size-3.5" aria-hidden="true" />
          Import Git
        </SegmentedControlItem>
      </SegmentedControl>
    </div>

    {#if newMode === "template"}
      <form method="POST" action="?/create" class="mt-4 space-y-3">
        <div class="grid gap-1">
          <label class="text-xs font-medium" for="new-project-name">
            Project name
          </label>
          <input
            id="new-project-name"
            name="name"
            type="text"
            required
            placeholder="My Paper"
            class="border-border bg-background h-8 rounded-md border px-2.5 text-xs"
          />
        </div>

        <div class="grid gap-1">
          <label class="text-xs font-medium" for="new-project-template">
            Template
          </label>
          <select
            id="new-project-template"
            name="template"
            class="border-border bg-background h-8 rounded-md border px-2 text-xs"
          >
            {#each data.templates as tpl (tpl.id)}
              <option value={tpl.id}>{tpl.label} — {tpl.description}</option>
            {/each}
          </select>
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onclick={() => {
              newDialogOpen = false;
            }}
          >
            Cancel
          </Button>
          <Button type="submit">Create project</Button>
        </div>
      </form>
    {:else if newMode === "upload"}
      <form
        method="POST"
        action="?/importFiles"
        enctype="multipart/form-data"
        class="mt-4 space-y-3"
      >
        <div class="grid gap-1">
          <label class="text-xs font-medium" for="upload-project-files">
            Files
          </label>
          <input
            id="upload-project-files"
            name="files"
            type="file"
            multiple
            required
            class="border-border bg-background rounded-md border px-2.5 py-1.5 text-xs"
          />
        </div>

        <div class="grid gap-1">
          <label class="text-xs font-medium" for="upload-project-name">
            Project name
          </label>
          <input
            id="upload-project-name"
            name="name"
            type="text"
            required
            placeholder="Imported Project"
            class="border-border bg-background h-8 rounded-md border px-2.5 text-xs"
          />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onclick={() => {
              newDialogOpen = false;
            }}
          >
            Cancel
          </Button>
          <Button type="submit">Create project</Button>
        </div>
      </form>
    {:else}
      <form method="POST" action="?/importGit" class="mt-4 space-y-3">
        <div class="grid gap-1">
          <label class="text-xs font-medium" for="git-project-name">
            Project name
          </label>
          <input
            id="git-project-name"
            name="name"
            type="text"
            required
            placeholder="Imported Paper"
            class="border-border bg-background h-8 rounded-md border px-2.5 text-xs"
          />
        </div>

        <div class="grid gap-1">
          <label class="text-xs font-medium" for="git-remote-url">
            Repository URL
          </label>
          <input
            id="git-remote-url"
            name="gitUrl"
            type="url"
            required
            placeholder="https://github.com/org/repo.git"
            class="border-border bg-background h-8 rounded-md border px-2.5 text-xs"
          />
        </div>

        <div class="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onclick={() => {
              newDialogOpen = false;
            }}
          >
            Cancel
          </Button>
          <Button type="submit">Import project</Button>
        </div>
      </form>
    {/if}
  </DialogContent>
</Dialog>

<Dialog
  open={Boolean(renamingProject)}
  onOpenChange={(open) => {
    if (!open) renamingProject = null;
  }}
>
  <DialogBackdrop class="fixed inset-0 z-50 bg-black/50" />
  <DialogContent
    class="border-border bg-popover text-popover-foreground fixed inset-0 z-50 m-auto h-fit w-[min(24rem,calc(100vw-2rem))] rounded-xl border p-5 shadow-2xl"
  >
    <DialogTitle class="text-base font-semibold">Rename project</DialogTitle>
    <form method="POST" action="?/rename" class="mt-4 space-y-3">
      <input type="hidden" name="projectId" value={renamingProject?.id ?? ""} />
      <div class="grid gap-1">
        <label class="text-xs font-medium" for="rename-project-name">Name</label
        >
        <input
          id="rename-project-name"
          name="name"
          type="text"
          required
          bind:value={renameDraft}
          class="border-border bg-background h-8 rounded-md border px-2.5 text-xs"
        />
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="outline"
          onclick={() => {
            renamingProject = null;
          }}
        >
          Cancel
        </Button>
        <Button type="submit">Save</Button>
      </div>
    </form>
  </DialogContent>
</Dialog>

<Dialog
  open={Boolean(taggingProject)}
  onOpenChange={(open) => {
    if (!open) taggingProject = null;
  }}
>
  <DialogBackdrop class="fixed inset-0 z-50 bg-black/50" />
  <DialogContent
    class="border-border bg-popover text-popover-foreground fixed inset-0 z-50 m-auto h-fit w-[min(24rem,calc(100vw-2rem))] rounded-xl border p-5 shadow-2xl"
  >
    <DialogTitle class="text-base font-semibold">Edit tags</DialogTitle>
    <form method="POST" action="?/setTags" class="mt-4 space-y-3">
      <input type="hidden" name="projectId" value={taggingProject?.id ?? ""} />
      <div class="grid gap-1">
        <label class="text-xs font-medium" for="edit-project-tags">Tags</label>
        <input
          id="edit-project-tags"
          name="tags"
          type="text"
          bind:value={tagsDraft}
          placeholder="research, latex"
          class="border-border bg-background h-8 rounded-md border px-2.5 text-xs"
        />
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <Button
          type="button"
          variant="outline"
          onclick={() => {
            taggingProject = null;
          }}
        >
          Cancel
        </Button>
        <Button type="submit">Save</Button>
      </div>
    </form>
  </DialogContent>
</Dialog>
