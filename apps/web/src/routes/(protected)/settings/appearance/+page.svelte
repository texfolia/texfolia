<script lang="ts">
  import AppearanceSettings from "#lib/components/settings/appearance-settings.svelte";

  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>Appearance | Texfolia</title></svelte:head>

<AppearanceSettings editor={data.settings.editor} />
