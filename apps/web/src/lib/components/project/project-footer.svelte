<script lang="ts">
  import { CircleAlert, CircleX, PanelBottom, Sparkles } from "@lucide/svelte";
  import { Button as UiButton } from "@ui-sdk/svelte/button";
  import { Toolbar } from "@ui-sdk/svelte/toolbar";

  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { type ToolPanelId, toolPanels } from "#lib/projects/dock-layout.ts";
  import { projectShortcuts, toolShortcuts } from "#lib/projects/shortcuts.ts";
  import {
    formatDisplayShortcut,
    type ProjectWorkspaceState,
  } from "#lib/projects/workspace-state.svelte.ts";

  import { toolIcons } from "./tool-icons.ts";

  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
  }

  let { workspace }: Props = $props();

  const leftPanelLaunchers: readonly ToolPanelId[] = [
    "project",
    "search",
    "outline",
    "symbols",
    "git",
    "review",
  ];

  const ChatsIcon = toolIcons.chats;

  const liveStatus = $derived(
    workspace.compiling
      ? "Compiling…"
      : workspace.saving
        ? "Saving…"
        : workspace.statusText || "Ready",
  );

  const activeFile = $derived(workspace.activeFileNode);

  const languageLabel = $derived.by(() => {
    const path = activeFile?.path.toLowerCase();
    if (!path) return null;
    if (path.endsWith(".tex") || path.endsWith(".sty") || path.endsWith(".cls"))
      return "LaTeX";
    if (path.endsWith(".bib")) return "BibTeX";
    if (path.endsWith(".md") || path.endsWith(".mdx")) return "Markdown";
    if (path.endsWith(".json")) return "JSON";
    if (path.endsWith(".toml")) return "TOML";
    if (path.endsWith(".yaml") || path.endsWith(".yml")) return "YAML";
    if (path.endsWith(".svg")) return "SVG";
    return "Plain Text";
  });

  const engineLabel = $derived(
    workspace.engine === "xelatex"
      ? "XeLaTeX"
      : workspace.engine === "lualatex"
        ? "LuaLaTeX"
        : "pdfLaTeX",
  );
</script>

<footer aria-label="Project status" class={styles.footer}>
  <div class={styles.footerLeft}>
    <Toolbar aria-label="Workspace panels" class={styles.footerGroup}>
      {#each leftPanelLaunchers as id (id)}
        {const Icon = $derived(toolIcons[id])}
        {const title = $derived(toolPanels[id].title)}
        {const shortcut = $derived(formatDisplayShortcut(toolShortcuts[id]))}
        {const open = $derived(workspace.isToolPanelOpen(id))}
        {const active = $derived(workspace.isToolPanelActive(id))}
        <Tooltip.Root>
          <Tooltip.Trigger>
            {#snippet render({ props })}
              <UiButton
                {...props}
                aria-label={title}
                data-open={open ? "" : undefined}
                data-active={active ? "" : undefined}
                class={styles.statusIconBtn}
                onclick={() => workspace.openToolPanel(id)}
                onpointerdown={(e: PointerEvent) => {
                  workspace.dragToolPanel(
                    id,
                    e,
                    e.currentTarget as HTMLElement,
                  );
                }}
              >
                <Icon aria-hidden="true" />
              </UiButton>
            {/snippet}
          </Tooltip.Trigger>
          <Tooltip.Content side="top">
            {shortcut ? `${title} (${shortcut})` : title}
          </Tooltip.Content>
        </Tooltip.Root>
      {/each}
    </Toolbar>

    <span class={styles.footerDivider} aria-hidden="true"></span>

    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet render({ props })}
          <UiButton
            {...props}
            aria-label="Problems"
            class={styles.statusBtn}
            aria-controls={workspace.bottomOpen ? "panel-bottom" : undefined}
            onclick={() => workspace.openBottomPanel("problems")}
          >
            <CircleX
              aria-hidden="true"
              class={workspace.errorCount ? styles.iconError : undefined}
            />
            <span>{workspace.errorCount}</span>
            <CircleAlert
              aria-hidden="true"
              class={workspace.warningCount ? styles.iconWarning : undefined}
            />
            <span>{workspace.warningCount}</span>
          </UiButton>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content side="top">
        Problems ({formatDisplayShortcut(projectShortcuts.problems)})
      </Tooltip.Content>
    </Tooltip.Root>

    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet render({ props })}
          <UiButton
            {...props}
            aria-label="Bottom panel"
            aria-controls={workspace.bottomOpen ? "panel-bottom" : undefined}
            data-open={workspace.bottomOpen ? "" : undefined}
            class={styles.statusIconBtn}
            onclick={() => workspace.openBottomPanel("output")}
          >
            <PanelBottom aria-hidden="true" />
          </UiButton>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content side="top">
        Output ({formatDisplayShortcut(projectShortcuts.bottom)})
      </Tooltip.Content>
    </Tooltip.Root>

    <span class={styles.footerLiveStatus} role="status" aria-live="polite">
      {liveStatus}
    </span>
  </div>

  <div class={styles.footerRight}>
    {#if activeFile}
      <div class={styles.fileInfoGroup}>
        {#if workspace.cursor}
          <span class={styles.fileMetaItem}>
            Ln {workspace.cursor.line}, Col {workspace.cursor.col}
          </span>
        {/if}
        <span class={styles.fileMetaItem}>UTF-8</span>
        {#if languageLabel}
          <span class={styles.fileMetaItem}>{languageLabel}</span>
        {/if}
      </div>
    {/if}

    <UiButton
      aria-label="Compile engine: {engineLabel}"
      class={styles.statusBtn}
      onclick={() => {
        workspace.settingsDialogOpen = true;
      }}
    >
      <span>{engineLabel}</span>
    </UiButton>

    <span class={styles.footerDivider} aria-hidden="true"></span>

    <Toolbar aria-label="Agent tools" class={styles.footerGroup}>
      <Tooltip.Root>
        <Tooltip.Trigger>
          {#snippet render({ props })}
            <UiButton
              {...props}
              aria-label="Chats"
              data-open={workspace.isToolPanelOpen("chats") ? "" : undefined}
              data-active={workspace.isToolPanelActive("chats")
                ? ""
                : undefined}
              class={styles.statusIconBtn}
              onclick={() => workspace.openToolPanel("chats")}
              onpointerdown={(e: PointerEvent) => {
                workspace.dragToolPanel(
                  "chats",
                  e,
                  e.currentTarget as HTMLElement,
                );
              }}
            >
              <ChatsIcon aria-hidden="true" />
            </UiButton>
          {/snippet}
        </Tooltip.Trigger>
        <Tooltip.Content side="top">
          Chats ({formatDisplayShortcut(toolShortcuts.chats)})
        </Tooltip.Content>
      </Tooltip.Root>

      <Tooltip.Root>
        <Tooltip.Trigger>
          {#snippet render({ props })}
            <UiButton
              {...props}
              aria-label="Agent"
              data-open={workspace.isToolPanelOpen("agent") ? "" : undefined}
              data-active={workspace.isToolPanelActive("agent")
                ? ""
                : undefined}
              class={styles.agentLauncherBtn}
              onclick={() => workspace.openToolPanel("agent")}
              onpointerdown={(e: PointerEvent) => {
                workspace.dragToolPanel(
                  "agent",
                  e,
                  e.currentTarget as HTMLElement,
                );
              }}
            >
              <Sparkles aria-hidden="true" />
              <span>Agent</span>
            </UiButton>
          {/snippet}
        </Tooltip.Trigger>
        <Tooltip.Content side="top">
          Agent ({formatDisplayShortcut(toolShortcuts.agent)})
        </Tooltip.Content>
      </Tooltip.Root>
    </Toolbar>
  </div>
</footer>
