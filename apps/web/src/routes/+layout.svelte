<script lang="ts">
  import "./layout.css";
  import { page } from "$app/state";
  import type { Snippet } from "svelte";

  import favicon from "#lib/assets/favicon.svg";
  import {
    defaultAppearance,
    slotSource,
  } from "#lib/editor/themes/appearance.ts";
  import {
    pageThemeStyle,
    usesWorkspaceTheme,
  } from "#lib/editor/themes/page-theme.ts";
  import { resolveVariant } from "#lib/editor/themes/themes.ts";

  import fields from "#lib/components/ui/fields.module.css";
  import surface from "#lib/components/ui/surface.module.css";

  let { children }: { children: Snippet } = $props();

  const isWorkspace = $derived(usesWorkspaceTheme(page.url.pathname));
  const lightTheme = resolveVariant(slotSource(defaultAppearance, "light"));
  const darkTheme = resolveVariant(slotSource(defaultAppearance, "dark"));
  const workspaceThemeCss = pageThemeStyle(lightTheme, darkTheme);

  $effect(() => {
    const stored = localStorage.getItem("texfolia-theme");
    const scheme =
      stored === "light" || stored === "dark" || stored === "system"
        ? stored
        : "system";
    const dark =
      scheme === "dark" ||
      (scheme === "system" &&
        window.matchMedia("(prefers-color-scheme: dark)").matches);

    if (isWorkspace) {
      document.documentElement.dataset.colorScheme = scheme;
    } else {
      delete document.documentElement.dataset.colorScheme;
    }
    document.documentElement.classList.toggle("dark", dark);

    const bodyClasses = [
      "web-page",
      "bg-background",
      "text-foreground",
      surface.surface,
      fields.fields,
    ].filter(Boolean);
    document.body.classList.add(...bodyClasses);
    return () => {
      document.body.classList.remove(...bodyClasses);
    };
  });
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
  <title>Texfolia</title>
  {#if isWorkspace}
    {@html `<style>${workspaceThemeCss}</style>`}
  {/if}
</svelte:head>

<div
  class="web-page bg-background text-foreground {surface.surface} {fields.fields} min-h-dvh"
>
  {@render children()}
</div>
