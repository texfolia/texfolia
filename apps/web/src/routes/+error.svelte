<script lang="ts">
  import { page } from "$app/state";

  import Footer from "#lib/components/footer.svelte";
  import Header from "#lib/components/header.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
</script>

<svelte:head><title>{page.status} | Texfolia</title></svelte:head>

<div class="bg-background text-foreground flex min-h-dvh flex-col">
  <Header />
  <main
    class="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-16 text-center"
  >
    <p class="text-muted-foreground font-mono text-sm">{page.status}</p>
    <h1 class="text-2xl font-semibold tracking-tight">
      {page.error?.message || "Something went wrong"}
    </h1>
    <div class="mt-4 flex flex-wrap items-center justify-center gap-2.5">
      <Button href="/" size="sm">Back home</Button>
      <Button href="https://docs.texfolia.com/" variant="outline" size="sm">
        Documentation
      </Button>
    </div>
  </main>
  <Footer />
</div>
