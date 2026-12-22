<script lang="ts">
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  interface Props {
    workspace: ProjectWorkspaceState;
  }

  let { workspace }: Props = $props();

  const visible = $derived(workspace.collaborators.slice(0, 4));
  const extra = $derived(workspace.collaborators.slice(4));
</script>

{#if visible.length > 0}
  <div class="facepile" aria-label="Active collaborators">
    {#each visible as person, idx (`${person.id ?? person.name}:${idx}`)}
      {const displayName = $derived(person.name || "Collaborator")}
      {const following = $derived(workspace.followingName === displayName)}
      <Tooltip.Root>
        <Tooltip.Trigger>
          {#snippet render({ props })}
            <button
              {...props}
              type="button"
              aria-label="Follow {displayName}"
              aria-pressed={following}
              data-following={following ? "" : undefined}
              style="--person-color: {person.color}"
              class="facepile-btn"
              onclick={() => workspace.toggleFollow(displayName)}
            >
              <span class="facepile-dot"
                >{displayName
                  ?.trim()
                  .match(/(?:^|\s)\S/g)
                  ?.slice(0, 2)
                  .join("")
                  .replace(/\s/g, "")
                  .toUpperCase() || "U"}</span
              >
            </button>
          {/snippet}
        </Tooltip.Trigger>
        <Tooltip.Content side="bottom">
          {person.filePath
            ? `${displayName} in ${person.filePath}`
            : displayName}
        </Tooltip.Content>
      </Tooltip.Root>
    {/each}

    {#if extra.length > 0}
      <span class="facepile-extra" title={extra.map((p) => p.name).join(", ")}>
        +{extra.length}
      </span>
    {/if}
  </div>
{/if}

<style>
  .facepile {
    display: flex;
    align-items: center;
  }

  .facepile-btn {
    display: inline-grid;
    place-items: center;
    width: 1.625rem;
    height: 1.625rem;
    margin-inline-start: -0.25rem;
    border: none;
    border-radius: var(--radius-full);
    background: transparent;
    padding: 0;
    cursor: pointer;
    outline: none;
  }

  .facepile-btn:first-child {
    margin-inline-start: 0;
  }

  .facepile-dot {
    display: grid;
    place-items: center;
    width: 1.375rem;
    height: 1.375rem;
    border-radius: var(--radius-full);
    background-color: color-mix(
      in oklab,
      var(--person-color) 30%,
      var(--chrome)
    );
    color: var(--foreground);
    font-size: 0.625rem;
    font-weight: 600;
    box-shadow: 0 0 0 1px var(--background);
  }

  .facepile-btn[data-following] .facepile-dot {
    box-shadow: 0 0 0 2px var(--person-color);
  }

  .facepile-extra {
    display: grid;
    place-items: center;
    width: 1.375rem;
    height: 1.375rem;
    margin-inline-start: -0.25rem;
    border-radius: var(--radius-full);
    background-color: var(--muted);
    color: var(--muted-foreground);
    font-size: 0.625rem;
    font-weight: 500;
    box-shadow: 0 0 0 1px var(--background);
  }
</style>
