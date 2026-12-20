<script lang="ts">
  import { CircleAlert, CircleX, PanelBottom } from "@lucide/svelte";
  import { Button as UiButton } from "@ui-sdk/svelte/button";
  import { Toggle, ToggleIcon } from "@ui-sdk/svelte/toggle";
  import { Toolbar } from "@ui-sdk/svelte/toolbar";
  import {
    Tooltip,
    TooltipContent,
    TooltipShortcut,
    TooltipTrigger,
  } from "@ui-sdk/svelte/tooltip";

  import { projectShortcuts } from "#lib/projects/shortcuts.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import workspaceStyles from "./workspace.module.css";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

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

<footer aria-label="Project status" class={workspaceStyles.footer}>
  <Toolbar aria-label="Project tools">
    <Tooltip shortcut={projectShortcuts.bottom}>
      <TooltipTrigger>
        {#snippet render({ props })}
          <Toggle
            {...props}
            aria-label="Bottom panel"
            aria-controls={workspace.bottomOpen ? "panel-bottom" : undefined}
            pressed={workspace.bottomOpen}
            onPressedChange={(pressed) => workspace.setBottomOpen(pressed)}
          >
            <ToggleIcon>
              <PanelBottom aria-hidden="true" />
            </ToggleIcon>
          </Toggle>
        {/snippet}
      </TooltipTrigger>
      <TooltipContent side="top">
        Bottom panel
        <TooltipShortcut />
      </TooltipContent>
    </Tooltip>
  </Toolbar>

  <div
    class="flex min-w-0 flex-1 items-center gap-1 max-sm:order-first max-sm:basis-full"
  >
    <Tooltip shortcut={projectShortcuts.problems}>
      <TooltipTrigger>
        {#snippet render({ props })}
          <UiButton
            {...props}
            class={workspaceStyles.statusItem}
            aria-controls={workspace.bottomOpen ? "panel-bottom" : undefined}
            onclick={() => workspace.toggleBottomPanel("problems")}
          >
            <CircleX
              aria-hidden="true"
              class={workspace.errorCount
                ? workspaceStyles.statusError
                : undefined}
            />
            <span>{workspace.errorCount}</span>
            <CircleAlert
              aria-hidden="true"
              class={workspace.warningCount
                ? workspaceStyles.statusWarning
                : undefined}
            />
            <span>{workspace.warningCount}</span>
          </UiButton>
        {/snippet}
      </TooltipTrigger>
      <TooltipContent side="top">
        Problems
        <TooltipShortcut />
      </TooltipContent>
    </Tooltip>

    <span
      class="{workspaceStyles.statusItem} min-w-0 truncate"
      role="status"
      aria-live="polite"
    >
      {liveStatus}
    </span>

    <span
      class="{workspaceStyles.statusItem} ms-auto min-w-0 truncate max-sm:hidden"
      title={activeLabel}
    >
      {activeLabel}
    </span>
  </div>
</footer>
