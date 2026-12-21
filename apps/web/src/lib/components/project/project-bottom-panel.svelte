<script lang="ts">
  import { CircleX, Info, TriangleAlert, X } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Tabs from "#lib/components/ui/tabs/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import {
    COMMAND_HOTKEYS,
    formatCommandShortcut,
  } from "#lib/projects/commands.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./project-panels.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
  }

  let { workspace }: Props = $props();

  const severityRank: Record<string, number> = {
    error: 0,
    warning: 1,
    info: 2,
  };

  const groupedProblems = $derived.by(() => {
    const groups = new Map<string, typeof workspace.allProblems>();
    for (const p of workspace.allProblems) {
      const existing = groups.get(p.path) ?? [];
      existing.push(p);
      groups.set(p.path, existing);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, items]) => ({
        path,
        items: [...items].sort(
          (a, b) =>
            (severityRank[a.severity] ?? 3) - (severityRank[b.severity] ?? 3) ||
            a.line - b.line,
        ),
      }));
  });

  const compileLog = $derived(workspace.activeBuild?.log ?? "");
  const closeShortcut = $derived(
    formatCommandShortcut(COMMAND_HOTKEYS["view.toggleBottom"]),
  );
</script>

<section id="panel-bottom" aria-label="Bottom panel" class={styles.panel}>
  <div class={styles.panelHeader}>
    <Tabs.Root
      value={workspace.bottomTab}
      onValueChange={(next) => {
        if (next === "problems" || next === "output") {
          workspace.bottomTab = next;
        }
      }}
    >
      <Tabs.List variant="underline">
        <Tabs.Tab value="problems">
          Problems
          {#if workspace.allProblems.length > 0}
            <Badge variant="secondary" size="sm">
              {workspace.allProblems.length}
            </Badge>
          {/if}
        </Tabs.Tab>
        <Tabs.Tab value="output">Output</Tabs.Tab>
      </Tabs.List>
    </Tabs.Root>

    <Tooltip.Root>
      <Tooltip.Trigger>
        {#snippet render({ props })}
          <Button
            {...props}
            variant="ghost"
            size="icon-xs"
            aria-label="Close panel"
            onclick={() => workspace.setBottomOpen(false)}
          >
            <X aria-hidden="true" />
          </Button>
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content side="top">
        Close panel ({closeShortcut})
      </Tooltip.Content>
    </Tooltip.Root>
  </div>

  <div class={styles.panelScroll}>
    {#if workspace.bottomTab === "problems"}
      {#if groupedProblems.length === 0}
        <p class={styles.muted}>No live problems found.</p>
      {:else}
        <div class={styles.stack}>
          {#each groupedProblems as group (group.path)}
            <div>
              <div class={styles.groupHeading}>{group.path}</div>
              <div class={styles.stackTight}>
                {#each group.items as item, idx (`${group.path}:${item.line}:${idx}`)}
                  <button
                    type="button"
                    class={styles.rowButton}
                    onclick={() =>
                      workspace.revealSource(group.path, item.line)}
                  >
                    {#if item.severity === "error"}
                      <CircleX class={styles.iconError} aria-hidden="true" />
                    {:else if item.severity === "warning"}
                      <TriangleAlert
                        class={styles.iconWarning}
                        aria-hidden="true"
                      />
                    {:else}
                      <Info class={styles.iconInfo} aria-hidden="true" />
                    {/if}
                    <span class="sr-only">{item.severity}:</span>
                    <span class={styles.truncate}>{item.message}</span>
                    <Badge variant="secondary" size="sm">L{item.line}</Badge>
                  </button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      {/if}
    {:else if compileLog}
      <pre class={styles.preLog}>{compileLog}</pre>
    {:else}
      <p class={styles.muted}>Compile the project to see its log here.</p>
    {/if}
  </div>
</section>
