<script lang="ts">
  import SiteFooter from "#lib/components/site-footer.svelte";
  import SiteHeader from "#lib/components/site-header.svelte";

  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
</script>

<svelte:head>
  <title>Pricing | Texfolia</title>
</svelte:head>

<div class="bg-background text-foreground min-h-screen">
  <SiteHeader signedIn={Boolean(data.user)} />

  <main id="main" class="mx-auto max-w-5xl space-y-10 px-4 py-16">
    <div class="space-y-2">
      <h1 class="text-3xl font-semibold tracking-tight">
        Simple, predictable pricing
      </h1>
      <p class="text-muted-foreground text-sm">
        Start free and upgrade when your team grows.
      </p>
    </div>

    <div class="grid grid-cols-1 gap-6 md:grid-cols-3">
      <div
        class="border-border flex flex-col justify-between rounded-xl border p-6"
      >
        <div class="space-y-3">
          <h2 class="text-base font-semibold">Free</h2>
          <p class="text-3xl font-semibold tabular-nums">$0</p>
          <ul class="text-muted-foreground space-y-1.5 text-xs">
            <li>Unlimited LaTeX projects</li>
            <li>Real-time collaboration</li>
            <li>pdfLaTeX, XeLaTeX, LuaLaTeX</li>
          </ul>
        </div>
        <a
          href="/projects"
          class="border-border hover:bg-hover mt-6 block rounded-md border py-2 text-center text-xs"
        >
          Get started
        </a>
      </div>

      <div
        class="border-primary flex flex-col justify-between rounded-xl border p-6"
      >
        <div class="space-y-3">
          <h2 class="text-base font-semibold">Pro</h2>
          <p class="text-3xl font-semibold tabular-nums">
            $15<span class="text-muted-foreground text-xs font-normal">/mo</span
            >
          </p>
          <ul class="text-muted-foreground space-y-1.5 text-xs">
            <li>Priority compile queue &amp; 5-min timeout</li>
            <li>Git sync &amp; Compile API keys</li>
            <li>Managed AI assistant credits</li>
          </ul>
        </div>
        <a
          href="/settings/billing?plan=pro"
          class="bg-primary text-primary-foreground mt-6 block rounded-md py-2 text-center text-xs font-medium"
        >
          Upgrade to Pro
        </a>
      </div>

      <div
        class="border-border flex flex-col justify-between rounded-xl border p-6"
      >
        <div class="space-y-3">
          <h2 class="text-base font-semibold">Team</h2>
          <p class="text-3xl font-semibold tabular-nums">
            $20<span class="text-muted-foreground text-xs font-normal"
              >/user/mo</span
            >
          </p>
          <ul class="text-muted-foreground space-y-1.5 text-xs">
            <li>Shared organizations &amp; teams</li>
            <li>Centralized billing &amp; seat management</li>
            <li>Role-based project permissions</li>
          </ul>
        </div>
        <a
          href="/settings/billing?plan=team"
          class="border-border hover:bg-hover mt-6 block rounded-md border py-2 text-center text-xs"
        >
          Create team
        </a>
      </div>
    </div>
  </main>

  <SiteFooter />
</div>
