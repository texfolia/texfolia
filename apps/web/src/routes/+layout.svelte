<script lang="ts">
  import "./layout.css";
  import { page } from "$app/state";
  import type { Snippet } from "svelte";

  import favicon from "#lib/assets/favicon.svg";
  import {
    activeMode,
    type Appearance,
    slotSource,
  } from "#lib/editor/themes/appearance.ts";
  import {
    pageThemeStyle,
    usesWorkspaceTheme,
  } from "#lib/editor/themes/page-theme.ts";
  import { setThemeContext } from "#lib/editor/themes/theme-context.ts";
  import { resolveVariant } from "#lib/editor/themes/themes.ts";

  import type { LayoutData } from "./$types";

  let { data, children }: { data: LayoutData; children: Snippet } = $props();

  let previewAppearance = $state<Appearance | undefined>(undefined);
  let systemDark = $state(false);

  $effect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      systemDark = query.matches;
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  });

  const shownAppearance = $derived(
    previewAppearance ?? data.settings.appearance,
  );
  const isWorkspace = $derived(usesWorkspaceTheme(page.url.pathname));
  const lightTheme = $derived(
    resolveVariant(slotSource(shownAppearance, "light")),
  );
  const darkTheme = $derived(
    resolveVariant(slotSource(shownAppearance, "dark")),
  );
  const activeTheme = $derived(
    activeMode(shownAppearance.scheme, systemDark) === "dark"
      ? darkTheme
      : lightTheme,
  );
  const workspaceThemeCss = $derived(pageThemeStyle(lightTheme, darkTheme));

  setThemeContext({
    get dark() {
      return systemDark;
    },
    get theme() {
      return activeTheme;
    },
    get appearance() {
      return data.settings.appearance;
    },
    preview(next: Appearance | undefined) {
      previewAppearance = next;
    },
  });

  $effect(() => {
    const scheme = shownAppearance.scheme;
    const dark = activeMode(scheme, systemDark) === "dark";

    if (isWorkspace) {
      document.documentElement.dataset.colorScheme = scheme;
      document.documentElement.dataset.theme = activeTheme.id;
    } else {
      delete document.documentElement.dataset.colorScheme;
      delete document.documentElement.dataset.theme;
    }
    document.documentElement.classList.toggle("dark", dark);
  });
</script>

<svelte:head>
  <link rel="icon" href={favicon} />
  <title>Texfolia</title>
  {#if isWorkspace}
    {@html `<style>${workspaceThemeCss}</style>`}
  {/if}
</svelte:head>

<div class="texfolia-app">
  {@render children()}
</div>

<style>
  .texfolia-app {
    min-height: 100dvh;
    background-color: var(--background);
    color: var(--foreground);
  }
</style>
