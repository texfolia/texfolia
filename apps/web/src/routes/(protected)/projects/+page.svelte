<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import {
    FolderOpen,
    GitBranch,
    LayoutGrid,
    List,
    Menu as MenuIcon,
    MoreHorizontal,
    Plus,
    Search,
    Trash2,
  } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { authClient } from "#lib/auth-client.ts";
  import { getAppShellContext } from "#lib/components/app-shell-context.ts";
  import ProjectPdfThumbnail from "#lib/components/projects/project-pdf-thumbnail.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import * as Avatar from "#lib/components/ui/avatar/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import * as Empty from "#lib/components/ui/empty/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import * as Frame from "#lib/components/ui/frame/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Menu from "#lib/components/ui/menu/index.ts";
  import * as SegmentedControl from "#lib/components/ui/segmented-control/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";
  import * as Toggle from "#lib/components/ui/toggle/index.ts";

  import type { ActionData, PageData } from "./$types";

  import appShellStyles from "#lib/components/app-shell.module.css";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  const appShell = getAppShellContext();

  let search = $state("");
  let ownerFilter = $state("all");
  let tagFilter = $state<string | null>(null);
  const tagOptions = $derived([
    { value: "all", label: "All tags" },
    ...[...new Set(data.projects.flatMap((p) => p.tags.map((tag) => tag.name)))]
      .sort((a, b) => a.localeCompare(b))
      .map((name) => ({ value: `tag:${name}`, label: name })),
  ]);
  const selectedTag = $derived(
    tagOptions.some(({ value }) => value === tagFilter) ? tagFilter : "all",
  );
  let sort = $state<string | null>("modified");
  let layoutView = $state<"list" | "grid">("grid");
  let newDialogOpen = $state(false);
  let newMode = $state("template");
  let selectedTemplateId = $state<string | null>(null);
  const templateId = $derived(
    selectedTemplateId ?? data.templates[0]?.id ?? null,
  );
  let renamingProject = $state<{ id: string; name: string } | null>(null);
  let renameDraft = $state("");
  let taggingProject = $state<{ id: string; name: string } | null>(null);
  let tagsDraft = $state("");

  const initials = $derived(
    data.userName
      ?.trim()
      .match(/(?:^|\s)\S/g)
      ?.slice(0, 2)
      .join("")
      .replace(/\s/g, "")
      .toUpperCase() || "U",
  );

  onMount(() => {
    const saved = localStorage.getItem("texfolia:projects-view");
    if (saved === "list" || saved === "grid") layoutView = saved;
  });

  function setLayoutView(next: "list" | "grid") {
    layoutView = next;
    localStorage.setItem("texfolia:projects-view", next);
  }

  async function postProjectAction(action: string, projectId: string) {
    const body = new FormData();
    body.append("projectId", projectId);
    await fetch(`?/${action}`, { method: "POST", body });
    await invalidateAll();
  }

  const trashed = $derived(data.view === "trash");

  const filteredProjects = $derived.by(() => {
    const q = search.trim().toLowerCase();
    const list = data.projects.filter((p) => {
      if (ownerFilter === "mine" && p.role !== "owner") return false;
      if (ownerFilter === "shared" && p.role === "owner") return false;
      if (
        selectedTag !== "all" &&
        !p.tags.some(({ name }) => `tag:${name}` === selectedTag)
      )
        return false;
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

{#snippet projectMenu(item: (typeof data.projects)[number])}
  <Menu.Root>
    <Menu.Trigger>
      {#snippet render({ props })}
        <Button
          {...props}
          variant="ghost"
          size="icon-xs"
          aria-label="Actions for {item.name}"
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      {/snippet}
    </Menu.Trigger>
    <Menu.Content align="end">
      <Menu.Item value="open">
        {#snippet render({ props })}
          <a {...props} href="/project/{item.id}">Open</a>
        {/snippet}
      </Menu.Item>
      {#if !trashed}
        <Menu.Item
          value="rename"
          onSelect={() => {
            renamingProject = { id: item.id, name: item.name };
            renameDraft = item.name;
          }}
        >
          Rename…
        </Menu.Item>
        <Menu.Item
          value="tags"
          onSelect={() => {
            taggingProject = { id: item.id, name: item.name };
            tagsDraft = item.tags.map((t) => t.name).join(", ");
          }}
        >
          Edit tags…
        </Menu.Item>
        <Menu.Item
          value="duplicate"
          onSelect={() => void postProjectAction("duplicate", item.id)}
        >
          Duplicate
        </Menu.Item>
        <Menu.Separator />
        <Menu.Item
          value="trash"
          variant="destructive"
          onSelect={() => void postProjectAction("trash", item.id)}
        >
          Move to trash
        </Menu.Item>
      {:else}
        <Menu.Item
          value="restore"
          onSelect={() => void postProjectAction("restore", item.id)}
        >
          Restore
        </Menu.Item>
        <Menu.Separator />
        <Menu.Item
          value="delete"
          variant="destructive"
          onSelect={() => void postProjectAction("delete", item.id)}
        >
          Delete forever
        </Menu.Item>
      {/if}
    </Menu.Content>
  </Menu.Root>
{/snippet}

<main class="flex min-h-0 flex-1 flex-col">
  <div class="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-8 md:py-7">
    <div class="mx-auto flex max-w-6xl flex-col gap-5">
      <header class="flex flex-wrap items-center gap-3">
        <button
          type="button"
          aria-label="Open projects navigation"
          class="{appShellStyles.trigger} {appShellStyles.mobileOnly}"
          onclick={() => {
            appShell?.openMobileNav();
          }}
        >
          <MenuIcon aria-hidden="true" class={appShellStyles.triggerIcon} />
        </button>

        <h1 class="text-xl font-semibold tracking-tight">
          {trashed ? "Trash" : "Projects"}
        </h1>

        <div class="ms-auto flex flex-wrap items-center gap-2">
          <div class="w-60">
            <Input
              size="sm"
              type="search"
              clearable
              bind:value={search}
              aria-label="Search projects"
              placeholder="Search projects…"
            >
              {#snippet leading()}
                <Search aria-hidden="true" />
              {/snippet}
            </Input>
          </div>

          {#if !trashed}
            <Button
              type="button"
              size="sm"
              onclick={() => {
                newDialogOpen = true;
              }}
            >
              <Plus aria-hidden="true" />
              <span>New project</span>
            </Button>
          {/if}

          <Menu.Root>
            <Menu.Trigger>
              {#snippet render({ props })}
                <Button
                  {...props}
                  variant="outline"
                  size="sm"
                  aria-label={data.userEmail}
                >
                  <Avatar.Root size="xs">
                    <Avatar.Fallback>{initials}</Avatar.Fallback>
                  </Avatar.Root>
                  <span>{data.userName}</span>
                </Button>
              {/snippet}
            </Menu.Trigger>
            <Menu.Content align="end">
              <Menu.Item value="account">
                {#snippet render({ props })}
                  <a {...props} href="/settings/account">Account settings</a>
                {/snippet}
              </Menu.Item>
              <Menu.Separator />
              <Menu.Item value="sign-out" onSelect={signOut}>
                Sign out
              </Menu.Item>
            </Menu.Content>
          </Menu.Root>
        </div>
      </header>

      {#if trashed}
        <Alert.Root variant="info">
          <Alert.Description>
            Projects in the trash are permanently deleted after 30 days.
          </Alert.Description>
        </Alert.Root>
      {/if}

      {#if form && "error" in form && form.error}
        <Alert.Root variant="error">
          <Alert.Description>{String(form.error)}</Alert.Description>
        </Alert.Root>
      {/if}

      {#if !trashed}
        <div class="flex flex-wrap items-center gap-2.5">
          <SegmentedControl.Root
            aria-label="Filter by owner"
            bind:value={ownerFilter}
          >
            <SegmentedControl.Item value="all">All</SegmentedControl.Item>
            <SegmentedControl.Item value="mine">
              Owned by me
            </SegmentedControl.Item>
            <SegmentedControl.Item value="shared">
              Shared with me
            </SegmentedControl.Item>
          </SegmentedControl.Root>

          {#if tagOptions.length > 1}
            <Select.Root
              items={tagOptions}
              bind:value={() => selectedTag, (value) => (tagFilter = value)}
            >
              <Select.Trigger size="sm" aria-label="Filter by tag">
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                {#each tagOptions as option (option.value)}
                  <Select.Item value={option.value} label={option.label}>
                    {option.label}
                  </Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
          {/if}

          {#if ownerFilter !== "all" || selectedTag !== "all" || search}
            <Button
              variant="ghost"
              size="sm"
              onclick={() => {
                ownerFilter = "all";
                tagFilter = null;
                search = "";
              }}
            >
              Clear filters
            </Button>
          {/if}

          <div class="ms-auto flex items-center gap-2">
            <span
              class="text-muted-foreground text-xs tabular-nums"
              aria-live="polite"
            >
              {filteredProjects.length}
              {filteredProjects.length === 1 ? "project" : "projects"}
            </span>

            <Select.Root bind:value={sort}>
              <Select.Trigger size="sm" aria-label="Sort projects">
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value="modified" label="Last modified">
                  Last modified
                </Select.Item>
                <Select.Item value="name" label="Name">Name</Select.Item>
              </Select.Content>
            </Select.Root>

            <Toggle.Group
              aria-label="View layout"
              value={[layoutView]}
              onValueChange={(vals) => {
                const next = vals[0];
                if (next === "list" || next === "grid") setLayoutView(next);
              }}
            >
              <Toggle.Root value="list" aria-label="List view">
                <List aria-hidden="true" />
              </Toggle.Root>
              <Toggle.Root value="grid" aria-label="Card view">
                <LayoutGrid aria-hidden="true" />
              </Toggle.Root>
            </Toggle.Group>
          </div>
        </div>
      {/if}

      {#if filteredProjects.length === 0}
        <Empty.Root>
          <Empty.Media>
            {#if trashed}
              <Trash2 aria-hidden="true" />
            {:else}
              <FolderOpen aria-hidden="true" />
            {/if}
          </Empty.Media>
          <Empty.Header>
            <Empty.Title>
              {trashed ? "Trash is empty" : "No projects found"}
            </Empty.Title>
            <Empty.Description>
              {trashed
                ? "Deleted projects appear here before permanent removal."
                : "Create your first LaTeX project or import an existing Git repository."}
            </Empty.Description>
          </Empty.Header>
          {#if !trashed}
            <Empty.Content>
              <Button
                size="sm"
                onclick={() => {
                  newDialogOpen = true;
                }}
              >
                <Plus aria-hidden="true" />
                <span>Create your first project</span>
              </Button>
            </Empty.Content>
          {/if}
        </Empty.Root>
      {:else if layoutView === "grid"}
        <ul
          aria-label="Project cards"
          class="grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3"
        >
          {#each filteredProjects as item (item.id)}
            <li
              class="border-border bg-card hover:border-input flex min-w-0 flex-col justify-between rounded-2xl border p-4 shadow-xs transition-colors"
            >
              {#if item.latestBuildId}
                <a
                  href="/project/{item.id}"
                  class="border-border bg-muted mb-3 block aspect-4/3 overflow-hidden rounded-lg border"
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
                    class="block truncate text-sm font-semibold hover:underline hover:underline-offset-3"
                  >
                    {item.name}
                  </a>
                  <p class="text-muted-foreground mt-1 text-xs">
                    Updated {formatDate(item.updatedAt)} · {item.role}
                  </p>
                </div>
                {@render projectMenu(item)}
              </div>

              {#if item.tags.length > 0}
                <ul
                  aria-label="Tags"
                  class="mt-2.5 flex list-none flex-wrap gap-1 p-0"
                >
                  {#each item.tags as t (t.name)}
                    <li>
                      <Badge variant="secondary" size="sm">{t.name}</Badge>
                    </li>
                  {/each}
                </ul>
              {/if}

              {#if trashed}
                <div class="mt-3.5 flex items-center justify-between gap-2">
                  <Button
                    size="xs"
                    variant="outline"
                    onclick={() => postProjectAction("restore", item.id)}
                  >
                    Restore
                  </Button>
                  <form method="POST" action="?/delete">
                    <input type="hidden" name="projectId" value={item.id} />
                    <Button
                      type="submit"
                      size="xs"
                      variant="destructive-outline"
                    >
                      Delete forever
                    </Button>
                  </form>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <Frame.Root>
          <Frame.Panel flush>
            <Table.Root flush>
              <Table.Header>
                <Table.Row>
                  <Table.Head>Name</Table.Head>
                  <Table.Head>Role</Table.Head>
                  <Table.Head>Last modified</Table.Head>
                  <Table.Head class="text-right">
                    <span class="sr-only">Actions</span>
                  </Table.Head>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {#each filteredProjects as item (item.id)}
                  <Table.Row>
                    <Table.Cell>
                      <a
                        href="/project/{item.id}"
                        class="block truncate text-sm font-semibold hover:underline"
                      >
                        {item.name}
                      </a>
                    </Table.Cell>
                    <Table.Cell class="text-muted-foreground capitalize">
                      {item.role}
                    </Table.Cell>
                    <Table.Cell class="text-muted-foreground tabular-nums">
                      {formatDate(item.updatedAt)}
                    </Table.Cell>
                    <Table.Cell>
                      <div class="flex items-center justify-end gap-1.5">
                        {#if trashed}
                          <Button
                            size="xs"
                            variant="outline"
                            onclick={() =>
                              postProjectAction("restore", item.id)}
                          >
                            Restore
                          </Button>
                        {/if}
                        {@render projectMenu(item)}
                      </div>
                    </Table.Cell>
                  </Table.Row>
                {/each}
              </Table.Body>
            </Table.Root>
          </Frame.Panel>
        </Frame.Root>
      {/if}
    </div>
  </div>
</main>

<Dialog.Root bind:open={newDialogOpen}>
  <Dialog.Backdrop />
  <Dialog.Content width="30rem">
    <Dialog.Header>
      <div class="flex flex-col gap-1">
        <Dialog.Title>New project</Dialog.Title>
        <Dialog.Description>
          Start from a LaTeX template, upload files, or clone a Git repository.
        </Dialog.Description>
      </div>
      <Dialog.Close aria-label="Close" />
    </Dialog.Header>
    <Dialog.Body>
      <div class="flex flex-col gap-3.5">
        <SegmentedControl.Root aria-label="Creation mode" bind:value={newMode}>
          <SegmentedControl.Item value="template">
            Template
          </SegmentedControl.Item>
          <SegmentedControl.Item value="upload">Upload</SegmentedControl.Item>
          <SegmentedControl.Item value="git">
            <GitBranch aria-hidden="true" />
            <span>Import Git</span>
          </SegmentedControl.Item>
        </SegmentedControl.Root>

        {#if newMode === "template"}
          <form method="POST" action="?/create" class="flex flex-col gap-3.5">
            <Field.Root>
              <Field.Label>Project name</Field.Label>
              <Input name="name" required placeholder="My Paper" />
            </Field.Root>
            <Field.Root>
              <Field.Label>Template</Field.Label>
              <input type="hidden" name="template" value={templateId ?? ""} />
              <Select.Root
                value={templateId}
                onValueChange={(next) => {
                  selectedTemplateId = typeof next === "string" ? next : null;
                }}
              >
                <Select.Trigger aria-label="Template">
                  <Select.Value placeholder="Choose template" />
                </Select.Trigger>
                <Select.Content>
                  {#each data.templates as tpl (tpl.id)}
                    <Select.Item
                      value={tpl.id}
                      label={`${tpl.label} — ${tpl.description}`}
                    >
                      {tpl.label} — {tpl.description}
                    </Select.Item>
                  {/each}
                </Select.Content>
              </Select.Root>
            </Field.Root>
            <div class="flex justify-end gap-2 pt-1">
              <Button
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
            class="flex flex-col gap-3.5"
          >
            <Field.Root>
              <Field.Label>Files</Field.Label>
              <input
                name="files"
                type="file"
                multiple
                required
                class="border-input bg-background w-full rounded-lg border px-2.5 py-1.5 text-[0.8125rem]"
              />
            </Field.Root>
            <Field.Root>
              <Field.Label>Project name</Field.Label>
              <Input name="name" required placeholder="Imported Project" />
            </Field.Root>
            <div class="flex justify-end gap-2 pt-1">
              <Button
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
          <form
            method="POST"
            action="?/importGit"
            class="flex flex-col gap-3.5"
          >
            <Field.Root>
              <Field.Label>Project name</Field.Label>
              <Input name="name" required placeholder="Imported Paper" />
            </Field.Root>
            <Field.Root>
              <Field.Label>Repository URL</Field.Label>
              <Input
                name="gitUrl"
                type="url"
                required
                placeholder="https://github.com/org/repo.git"
              />
            </Field.Root>
            <div class="flex justify-end gap-2 pt-1">
              <Button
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
      </div>
    </Dialog.Body>
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root
  open={Boolean(renamingProject)}
  onOpenChange={(open) => {
    if (!open) renamingProject = null;
  }}
>
  <Dialog.Backdrop />
  <Dialog.Content width="24rem">
    <Dialog.Header>
      <Dialog.Title>Rename project</Dialog.Title>
      <Dialog.Close aria-label="Close" />
    </Dialog.Header>
    <Dialog.Body>
      <form method="POST" action="?/rename" class="flex flex-col gap-3.5">
        <input
          type="hidden"
          name="projectId"
          value={renamingProject?.id ?? ""}
        />
        <Field.Root>
          <Field.Label>Name</Field.Label>
          <Input name="name" required bind:value={renameDraft} />
        </Field.Root>
        <div class="flex justify-end gap-2 pt-1">
          <Button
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
    </Dialog.Body>
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root
  open={Boolean(taggingProject)}
  onOpenChange={(open) => {
    if (!open) taggingProject = null;
  }}
>
  <Dialog.Backdrop />
  <Dialog.Content width="24rem">
    <Dialog.Header>
      <Dialog.Title>Edit tags</Dialog.Title>
      <Dialog.Close aria-label="Close" />
    </Dialog.Header>
    <Dialog.Body>
      <form method="POST" action="?/setTags" class="flex flex-col gap-3.5">
        <input
          type="hidden"
          name="projectId"
          value={taggingProject?.id ?? ""}
        />
        <Field.Root>
          <Field.Label>Tags</Field.Label>
          <Input
            name="tags"
            bind:value={tagsDraft}
            placeholder="research, latex"
          />
          <Field.Description>Separate tags with commas.</Field.Description>
        </Field.Root>
        <div class="flex justify-end gap-2 pt-1">
          <Button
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
    </Dialog.Body>
  </Dialog.Content>
</Dialog.Root>
