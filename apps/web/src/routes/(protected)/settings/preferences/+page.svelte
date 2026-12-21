<script lang="ts">
  import { page } from "$app/state";

  import PreferencesSettings from "#lib/components/settings/preferences-settings.svelte";

  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  const section = $derived(
    page.url.searchParams.get("section") === "compile"
      ? "compile"
      : page.url.searchParams.get("section") === "spelling"
        ? "spelling"
        : "editor",
  );

  const title = $derived(
    section === "compile"
      ? "Compile"
      : section === "spelling"
        ? "Spelling and grammar"
        : "Editor",
  );
</script>

<svelte:head><title>{title} | Texfolia</title></svelte:head>

<PreferencesSettings {section} initialSettings={data.settings} />
