<script lang="ts">
  import Button from "#lib/components/ui/button.svelte";
</script>

<svelte:head>
  <title>Link unavailable | Texfolia</title>
</svelte:head>

<main
  class="bg-background text-foreground flex min-h-dvh flex-col items-center justify-center px-6 text-center"
>
  <h1 class="text-xl font-semibold">This link no longer works</h1>
  <p class="text-muted-foreground mt-2 max-w-md text-sm">
    This share link is invalid or has been revoked by the project owner.
  </p>
  <div class="mt-6">
    <Button href="/">Go home</Button>
  </div>
</main>
