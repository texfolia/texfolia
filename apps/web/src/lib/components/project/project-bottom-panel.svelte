<script lang="ts">
  import { CircleX, Info, TriangleAlert, X } from "@lucide/svelte";
  import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/svelte/tabs";
  import { ToolbarButton } from "@ui-sdk/svelte/toolbar";
  import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
  } from "@ui-sdk/svelte/tooltip";

  import { projectShortcuts } from "#lib/projects/shortcuts.ts";
  import {
    formatDisplayShortcut,
    type ProjectWorkspaceState,
  } from "#lib/projects/workspace-state.svelte.ts";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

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
</script>

<section
  id="panel-bottom"
  aria-label="Bottom panel"
  class="border-border bg-background flex h-full min-h-0 flex-col border-t"
>
  <Tabs
    value={workspace.bottomTab}
    onValueChange={(value) => {
      if (value === "problems" || value === "output") {
        workspace.bottomTab = value;
      }
    }}
    class="flex h-full min-h-0 flex-col"
  >
    <div
      class="bg-chrome flex h-8 shrink-0 items-center justify-between border-b border-(--hairline) px-2"
    >
      <TabsList
        aria-label="Bottom panel views"
        class="flex items-center gap-1 border-0 p-0"
      >
        <TabsTab
          value="problems"
          class="flex h-7 items-center rounded px-2 text-xs"
        >
          Problems
          {#if workspace.allProblems.length > 0}
            <span
              class="bg-muted ms-1.5 rounded-full px-1.5 text-[11px] tabular-nums"
            >
              {workspace.allProblems.length}
            </span>
          {/if}
        </TabsTab>
        <TabsTab
          value="output"
          class="flex h-7 items-center rounded px-2 text-xs"
        >
          Output
        </TabsTab>
      </TabsList>

      <Tooltip>
        <TooltipTrigger>
          {#snippet render({ props })}
            <ToolbarButton
              {...props}
              aria-label="Close panel"
              class="text-muted-foreground hover:bg-hover hover:text-foreground grid size-6 place-items-center rounded"
              onclick={() => workspace.setBottomOpen(false)}
            >
              <X class="size-3.5" aria-hidden="true" />
            </ToolbarButton>
          {/snippet}
        </TooltipTrigger>
        <TooltipContent side="top" class="flex items-center gap-2 text-xs">
          <span>Close panel</span>
          <kbd
            class="bg-muted text-muted-foreground rounded px-1 py-0.5 text-[10px]"
          >
            {formatDisplayShortcut(projectShortcuts.bottom)}
          </kbd>
        </TooltipContent>
      </Tooltip>
    </div>

    <div class="min-h-0 flex-1 overflow-auto">
      <TabsPanel value="problems" class="p-2">
        {#if groupedProblems.length === 0}
          <p class="text-muted-foreground p-3 text-xs">
            No live problems found.
          </p>
        {:else}
          <div class="space-y-3">
            {#each groupedProblems as group (group.path)}
              <div>
                <div
                  class="text-muted-foreground px-2 py-1 text-xs font-medium"
                >
                  {group.path}
                </div>
                <div class="space-y-0.5">
                  {#each group.items as item, idx (`${group.path}:${item.line}:${idx}`)}
                    <button
                      type="button"
                      class="hover:bg-hover flex w-full items-center gap-2 rounded px-2 py-1 text-left text-xs"
                      onclick={() =>
                        workspace.revealSource(group.path, item.line)}
                    >
                      {#if item.severity === "error"}
                        <CircleX
                          class="text-destructive size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      {:else if item.severity === "warning"}
                        <TriangleAlert
                          class="text-warning size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      {:else}
                        <Info
                          class="text-info size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      {/if}
                      <span class="sr-only">{item.severity}:</span>
                      <span class="min-w-0 flex-1 truncate">{item.message}</span
                      >
                      <span class="text-muted-foreground shrink-0 tabular-nums">
                        Line {item.line}
                      </span>
                    </button>
                  {/each}
                </div>
              </div>
            {/each}
          </div>
        {/if}
      </TabsPanel>

      <TabsPanel value="output" class="h-full">
        {#if compileLog}
          <pre
            class="p-3 font-mono text-xs whitespace-pre-wrap select-text">{compileLog}</pre>
        {:else}
          <p class="text-muted-foreground p-3 text-xs">
            Compile the project to see its log here.
          </p>
        {/if}
      </TabsPanel>
    </div>
  </Tabs>
</section>
