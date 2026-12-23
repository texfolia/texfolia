<script lang="ts">
  import {
    Eye,
    Files,
    FileText,
    LayoutGrid,
    Play,
    Sparkles,
  } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Menu from "#lib/components/ui/menu/index.ts";
  import { compileProject } from "#lib/projects/build.ts";
  import type {
    MobilePage,
    ProjectWorkspaceState,
  } from "#lib/projects/workspace-state.svelte.ts";

  import ProjectBottomPanel from "./project-bottom-panel.svelte";
  import ProjectDockCreateEntry from "./project-dock-create-entry.svelte";
  import ProjectEditor from "./project-editor.svelte";
  import ProjectPdfPanel from "./project-pdf-panel.svelte";
  import ProjectToolPanel from "./project-tool-panel.svelte";
  import { toolIcons } from "./tool-icons";

  import styles from "./project-mobile-workspace.module.css";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

  const secondaryPages = [
    { id: "search", label: "Search" },
    { id: "outline", label: "Outline" },
    { id: "symbols", label: "Symbols" },
    { id: "git", label: "Git" },
    { id: "review", label: "Review" },
    { id: "chats", label: "Chats" },
    { id: "problems", label: "Problems & Output" },
  ] as const;

  const page = $derived(workspace.mobilePage);
  const activeSecondaryLabel = $derived(
    secondaryPages.find(({ id }) => id === page)?.label,
  );
  const currentFile = $derived(workspace.activeFileNode ?? workspace.mainNode);
  const issueCount = $derived(workspace.errorCount + workspace.warningCount);

  function open(next: MobilePage) {
    workspace.mobilePage = next;
  }
</script>

<div class={styles.root}>
  {#if page === "editor" && currentFile}
    <div class={styles.pageHeader}>
      <span class={styles.pageTitle} title={currentFile.path}>
        {currentFile.path}
      </span>
      <Button variant="ghost" size="xs" onclick={() => open("files")}>
        <Files aria-hidden="true" />
        <span>Files</span>
      </Button>
    </div>
  {:else if activeSecondaryLabel}
    <div class={styles.pageHeader}>
      <span class={styles.pageTitle}>{activeSecondaryLabel}</span>
      <Button variant="ghost" size="xs" onclick={() => open("editor")}>
        Editor
      </Button>
    </div>
  {/if}

  <div class={styles.pageBody}>
    <!-- The editor stays mounted so other pages can act on it. -->
    <div class="min-h-0 flex-1" hidden={page !== "editor"}>
      {#if currentFile}
        {#key currentFile.id}
          <ProjectEditor {workspace} node={currentFile} />
        {/key}
      {:else}
        <div class={styles.emptyState}>
          <p class="text-muted-foreground text-sm">No file selected</p>
          <Button size="sm" variant="outline" onclick={() => open("files")}>
            Browse project files
          </Button>
        </div>
      {/if}
    </div>
    {#if page === "files"}
      <ProjectToolPanel {workspace} id="project" />
    {:else if page === "pdf"}
      {#if workspace.previewBuild}
        <ProjectPdfPanel {workspace} path={workspace.pdfPath} />
      {:else}
        <div class={styles.emptyState}>
          <p class="text-muted-foreground text-sm">No compiled PDF yet</p>
          <Button
            size="sm"
            loading={workspace.compiling}
            onclick={() => compileProject(workspace)}
          >
            <Play aria-hidden="true" fill="currentColor" />
            <span>Compile project</span>
          </Button>
        </div>
      {/if}
    {:else if page === "problems"}
      <ProjectBottomPanel {workspace} />
    {:else if page !== "editor"}
      <ProjectToolPanel {workspace} id={page} />
    {/if}
  </div>

  <div class={styles.floatingBarWrap}>
    <nav aria-label="Workspace panels" class={styles.floatingBar}>
      <button
        type="button"
        class={styles.tabBtn}
        data-active={page === "files" ? "" : undefined}
        aria-current={page === "files" ? "page" : undefined}
        onclick={() => open("files")}
      >
        <Files aria-hidden="true" />
        <span class={styles.tabLabel}>Files</span>
      </button>

      <button
        type="button"
        class={styles.tabBtn}
        data-active={page === "editor" ? "" : undefined}
        aria-current={page === "editor" ? "page" : undefined}
        onclick={() => open("editor")}
      >
        <FileText aria-hidden="true" />
        <span class={styles.tabLabel}>Editor</span>
      </button>

      <button
        type="button"
        class={styles.tabBtn}
        data-active={page === "pdf" ? "" : undefined}
        aria-current={page === "pdf" ? "page" : undefined}
        onclick={() => open("pdf")}
      >
        <Eye aria-hidden="true" />
        <span class={styles.tabLabel}>PDF</span>
      </button>

      <button
        type="button"
        class={styles.tabBtn}
        data-active={page === "agent" ? "" : undefined}
        aria-current={page === "agent" ? "page" : undefined}
        onclick={() => open("agent")}
      >
        <Sparkles aria-hidden="true" />
        <span class={styles.tabLabel}>Agent</span>
      </button>

      <Menu.Root>
        <Menu.Trigger>
          {#snippet render({ props })}
            <button
              {...props}
              type="button"
              class={styles.tabBtn}
              data-active={activeSecondaryLabel ? "" : undefined}
              aria-label="More panels"
            >
              <LayoutGrid aria-hidden="true" />
              <span class={styles.tabLabel}>
                {activeSecondaryLabel ?? "More"}
              </span>
            </button>
          {/snippet}
        </Menu.Trigger>
        <Menu.Content side="top" align="end">
          <Menu.Group>
            <Menu.GroupLabel>Panels</Menu.GroupLabel>
            {#each secondaryPages as item (item.id)}
              <Menu.Item value={item.id} onSelect={() => open(item.id)}>
                {#if item.id !== "problems"}
                  {const Icon = $derived(toolIcons[item.id])}
                  <Icon aria-hidden="true" class="size-3.5 opacity-75" />
                {/if}
                <span>
                  {item.label}
                  {#if item.id === "problems" && issueCount > 0}
                    ({issueCount})
                  {/if}
                </span>
              </Menu.Item>
            {/each}
          </Menu.Group>
        </Menu.Content>
      </Menu.Root>
    </nav>
  </div>
</div>

<ProjectDockCreateEntry {workspace} />
