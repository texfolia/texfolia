<script lang="ts">
  import type { Snippet } from "svelte";

  import Footer from "#lib/components/footer.svelte";
  import Header from "#lib/components/header.svelte";

  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children: Snippet } = $props();
</script>

<div class="bg-background text-foreground flex min-h-dvh flex-col">
  <Header signedIn={Boolean(data.user)} />
  <main id="main" class="flex-1">
    {@render children()}
  </main>
  <Footer />
</div>
