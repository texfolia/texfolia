<script lang="ts">
  import type { Snippet } from "svelte";

  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  let {
    workspace,
    children,
  }: {
    workspace: ProjectWorkspaceState;
    children: Snippet;
  } = $props();

  const following = $derived(workspace.followingCollaborator);
</script>

<div
  class="relative flex h-full min-h-0 flex-1 flex-col overflow-hidden"
  data-following={following ? "" : undefined}
  style={following ? `--follow-color: ${following.color}` : undefined}
>
  {@render children()}

  {#if following}
    <div
      class="pointer-events-none absolute inset-0 z-20 shadow-[inset_0_0_0_1.5px_var(--follow-color)]"
      aria-hidden="true"
    ></div>
    <button
      type="button"
      class="absolute end-3 bottom-3 z-30 flex items-center gap-2 rounded-md bg-[color-mix(in_oklab,var(--follow-color)_72%,black)] px-2.5 py-1 text-xs font-medium text-white shadow-md"
      onclick={() => workspace.stopFollowing()}
    >
      <span>Following {following.name}</span>
      <kbd class="rounded bg-white/20 px-1 py-0.5 text-[10px]">Esc</kbd>
    </button>
  {/if}
</div>
