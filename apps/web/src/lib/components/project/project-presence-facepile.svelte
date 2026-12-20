<script lang="ts">
  import {
    Tooltip,
    TooltipContent,
    TooltipTrigger,
  } from "@ui-sdk/svelte/tooltip";

  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

  const visible = $derived(workspace.collaborators.slice(0, 4));
  const extra = $derived(workspace.collaborators.slice(4));

  function initialsOf(name: string) {
    return (
      name
        .split(/\s+/)
        .map((s) => s[0])
        .join("")
        .slice(0, 2)
        .toUpperCase() || "?"
    );
  }
</script>

{#if visible.length > 0}
  <div class="flex items-center" aria-label="Active collaborators">
    {#each visible as person (person.name)}
      {const following = $derived(workspace.followingName === person.name)}
      <Tooltip>
        <TooltipTrigger>
          {#snippet render({ props })}
            <button
              {...props}
              type="button"
              aria-label="Follow {person.name}"
              aria-pressed={following}
              data-following={following ? "" : undefined}
              style="--person-color: {person.color}"
              class="-ms-1 grid size-[1.625rem] place-items-center rounded-full first:ms-0"
              onclick={() => workspace.toggleFollow(person.name)}
            >
              <span
                class="text-foreground ring-background grid size-[1.375rem] place-items-center rounded-full bg-[color-mix(in_oklab,var(--person-color)_30%,var(--chrome))] text-[10px] font-semibold ring-1 {following
                  ? 'ring-[3px] ring-(--person-color)'
                  : ''}"
              >
                {initialsOf(person.name)}
              </span>
            </button>
          {/snippet}
        </TooltipTrigger>
        <TooltipContent side="bottom" class="text-xs">
          <span>{person.name}</span>
          {#if person.filePath}
            <span class="text-muted-foreground"> in {person.filePath}</span>
          {/if}
        </TooltipContent>
      </Tooltip>
    {/each}

    {#if extra.length > 0}
      <span
        class="bg-muted text-muted-foreground ring-background -ms-1 grid size-[1.375rem] place-items-center rounded-full text-[10px] font-medium ring-1"
        title={extra.map((p) => p.name).join(", ")}
      >
        +{extra.length}
      </span>
    {/if}
  </div>
{/if}
