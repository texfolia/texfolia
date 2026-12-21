<script lang="ts">
  import { CircleAlert, CircleX, PanelBottom } from "@lucide/svelte";
  import { Button as UiButton } from "@ui-sdk/svelte/button";
  import { Toggle } from "@ui-sdk/svelte/toggle";
  import { Toolbar } from "@ui-sdk/svelte/toolbar";

  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { projectShortcuts } from "#lib/projects/shortcuts.ts";
  import {
    formatDisplayShortcut,
    type ProjectWorkspaceState,
  } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
  }

  let { workspace }: Props = $props();

  const liveStatus = $derived(
    workspace.compiling
      ? "Compiling…"
      : workspace.saving
        ? "Saving…"
        : workspace.statusText || "Ready",
  );

  const activeLabel = $derived(
    workspace.activeFileNode?.path ?? workspace.activePanel?.title ?? "",
  );
</script>

<footer aria-label="Project status" class={styles.footer}>
  <Toolbar aria-label="Project tools">
    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet render({ props })}
          <Toggle
            {...props}
            aria-label="Bottom panel"
            aria-controls={workspace.bottomOpen ? "panel-bottom" : undefined}
            pressed={workspace.bottomOpen}
            class={styles.statusBtn}
            onPressedChange={(pressed) => workspace.setBottomOpen(pressed)}
          >
            <PanelBottom aria-hidden="true" />
          </Toggle>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content side="top">
        Bottom panel ({formatDisplayShortcut(projectShortcuts.bottom)})
      </Tooltip.Content>
    </Tooltip.Root>
  </Toolbar>

  <div class={styles.footerStatus}>
    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet render({ props })}
          <UiButton
            {...props}
            aria-label="Problems"
            class={styles.statusBtn}
            aria-controls={workspace.bottomOpen ? "panel-bottom" : undefined}
            onclick={() => workspace.toggleBottomPanel("problems")}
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

    <span class={styles.truncate} role="status" aria-live="polite">
      {liveStatus}
    </span>

    {#if activeLabel}
      <span class={styles.activeFileLabel} title={activeLabel}>
        {activeLabel}
      </span>
    {/if}
  </div>
</footer>
