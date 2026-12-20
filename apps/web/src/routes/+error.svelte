<script lang="ts">
  import { page } from "$app/state";

  import SiteFooter from "#lib/components/site-footer.svelte";
  import SiteHeader from "#lib/components/site-header.svelte";
  import Button from "#lib/components/ui/button.svelte";

  import styles from "#lib/components/site.module.css";
</script>

<svelte:head><title>{page.status} | Texfolia</title></svelte:head>

<div class="flex min-h-dvh flex-col">
  <SiteHeader />
  <main
    class="{styles.container} flex flex-1 flex-col items-center justify-center py-20 text-center"
  >
    <p class="text-muted-foreground font-mono text-sm">{page.status}</p>
    <h1 class="mt-2 text-2xl font-semibold tracking-tight">
      {page.error?.message || "Something went wrong"}
    </h1>
    <div class="mt-6 flex flex-wrap items-center justify-center gap-3">
      <Button href="/">Back home</Button>
      <Button href="https://docs.texfolia.com/" variant="outline">
        Documentation
      </Button>
    </div>
  </main>
  <SiteFooter />
</div>
