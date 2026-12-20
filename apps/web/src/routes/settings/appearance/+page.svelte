<script lang="ts">
  import {
    SegmentedControl,
    SegmentedControlIndicator,
    SegmentedControlItem,
  } from "@ui-sdk/svelte/segmented-control";

  import { themeFamilies, variantName } from "#lib/editor/themes/catalog.ts";

  import type { PageData } from "./$types";

  import settingsStyles from "#lib/components/settings/settings.module.css";

  let { data }: { data: PageData } = $props();

  // svelte-ignore state_referenced_locally
  let scheme = $state<"system" | "light" | "dark">(
    data.appearance.scheme === "light" || data.appearance.scheme === "dark"
      ? data.appearance.scheme
      : "system",
  );
  // svelte-ignore state_referenced_locally
  let lightTheme = $state(data.appearance.light);
  // svelte-ignore state_referenced_locally
  let darkTheme = $state(data.appearance.dark);
  let status = $state("");

  const allVariants = themeFamilies.flatMap((f) => f.variants);
  const lightThemes = allVariants.filter((t) => t.mode === "light");
  const darkThemes = allVariants.filter((t) => t.mode === "dark");

  async function persist() {
    status = "";
    localStorage.setItem("texfolia-theme", scheme);
    const dark =
      scheme === "dark" ||
      (scheme === "system" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.colorScheme = scheme;
    document.documentElement.classList.toggle("dark", dark);

    const res = await fetch("/api/account/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        appearance: { scheme, light: lightTheme, dark: darkTheme },
      }),
    });
    status = res.ok ? "Appearance saved." : "Could not save appearance.";
  }
</script>

<svelte:head><title>Appearance | Texfolia</title></svelte:head>

<div class={settingsStyles.page}>
  <header class={settingsStyles.header}>
    <h1 class="text-xl font-semibold tracking-tight">Appearance</h1>
  </header>

  <div class={settingsStyles.stack}>
    <section class={settingsStyles.group}>
      <h2>Theme</h2>
      <div class={settingsStyles.items}>
        <div class={settingsStyles.item}>
          <div>
            <p class="font-medium">Color scheme</p>
            <p class="text-muted-foreground text-xs">
              Follow your system preference or lock light or dark mode.
            </p>
          </div>
          <SegmentedControl
            aria-label="Color scheme"
            value={scheme}
            onValueChange={(v) => {
              if (v === "system" || v === "light" || v === "dark") {
                scheme = v;
                persist();
              }
            }}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="system">System</SegmentedControlItem>
            <SegmentedControlItem value="light">Light</SegmentedControlItem>
            <SegmentedControlItem value="dark">Dark</SegmentedControlItem>
          </SegmentedControl>
        </div>

        <div class={settingsStyles.item}>
          <div>
            <p class="font-medium">Light theme</p>
            <p class="text-muted-foreground text-xs">
              Palette used in light mode across the workspace and editor.
            </p>
          </div>
          <select
            aria-label="Light theme"
            bind:value={lightTheme}
            onchange={persist}
            class="border-border bg-background h-8 rounded-md border px-2 text-xs"
          >
            {#each lightThemes as t (t.id)}
              <option value={t.id}>{variantName(t.id)}</option>
            {/each}
          </select>
        </div>

        <div class={settingsStyles.item}>
          <div>
            <p class="font-medium">Dark theme</p>
            <p class="text-muted-foreground text-xs">
              Palette used in dark mode across the workspace and editor.
            </p>
          </div>
          <select
            aria-label="Dark theme"
            bind:value={darkTheme}
            onchange={persist}
            class="border-border bg-background h-8 rounded-md border px-2 text-xs"
          >
            {#each darkThemes as t (t.id)}
              <option value={t.id}>{variantName(t.id)}</option>
            {/each}
          </select>
        </div>
      </div>
    </section>

    {#if status}
      <p class="text-muted-foreground text-xs" role="status">{status}</p>
    {/if}
  </div>
</div>
