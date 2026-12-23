<script lang="ts">
  import GuestProjectView from "#lib/components/project/guest-project-view.svelte";
  import ProjectWorkspace from "#lib/components/project/project-workspace.svelte";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

{#key data.projectId}
  {#if data.isGuest}
    <GuestProjectView projectId={data.projectId} workspace={data.workspace} />
  {:else}
    <ProjectWorkspace {data} recentProjects={data.shellRecentProjects} />
  {/if}
{/key}
