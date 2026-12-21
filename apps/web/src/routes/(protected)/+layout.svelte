<script lang="ts">
  import { page } from "$app/state";
  import type { Snippet } from "svelte";

  import AppShell from "#lib/components/app-shell.svelte";

  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children: Snippet } = $props();

  const pathname = $derived(page.url.pathname);
  const isProjectRoute = $derived(pathname.startsWith("/project/"));
  const isProjectsRoute = $derived(pathname === "/projects");
  const usesAppShell = $derived(
    Boolean(data.user) && (isProjectsRoute || isProjectRoute),
  );
  const userName = $derived(data.user?.name || data.user?.email || "User");
</script>

{#if usesAppShell}
  <AppShell
    mode={isProjectRoute ? "rail" : "expanded"}
    {userName}
    recentProjects={data.shellRecentProjects}
    usageMeters={data.usageMeters}
  >
    {@render children()}
  </AppShell>
{:else}
  {@render children()}
{/if}
