<script lang="ts">
  import { ArrowRight, CheckCircle2 } from "@lucide/svelte";

  import SiteFooter from "#lib/components/site-footer.svelte";
  import SiteHeader from "#lib/components/site-header.svelte";

  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>{data.title} | Texfolia</title>
</svelte:head>

<div class="bg-background text-foreground min-h-screen">
  <SiteHeader signedIn={Boolean(data.user)} />

  <main id="main" class="mx-auto max-w-4xl space-y-8 px-4 py-16">
    <div class="space-y-3">
      <h1 class="text-3xl font-semibold tracking-tight">{data.title}</h1>
      <p class="text-muted-foreground max-w-2xl text-base">{data.subtitle}</p>
    </div>

    <ul class="space-y-3">
      {#each data.points as point (point)}
        <li class="flex items-start gap-2.5 text-sm">
          <CheckCircle2
            class="text-primary mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
          <span>{point}</span>
        </li>
      {/each}
    </ul>

    <div>
      <a
        href="/login"
        class="bg-primary text-primary-foreground inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-medium"
      >
        Try Texfolia free
        <ArrowRight class="size-4" aria-hidden="true" />
      </a>
    </div>
  </main>

  <SiteFooter />
</div>
