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
  import { appearanceCookie } from "#lib/editor/themes/theme-cookie.ts";
  import { resolveVariant } from "#lib/editor/themes/themes.ts";

  import type { LayoutData } from "./$types";

  import fields from "#lib/components/ui/fields.module.css";
  import surface from "#lib/components/ui/surface.module.css";

  let { data, children }: { data: LayoutData; children: Snippet } = $props();

  let savedOverride = $state<Appearance | undefined>(undefined);
  let previewAppearance = $state<Appearance | undefined>(undefined);
  let systemDark = $state(false);

  const savedAppearance = $derived(savedOverride ?? data.settings.appearance);

  $effect(() => {
    void data.settings.appearance;
    savedOverride = undefined;
  });

  $effect(() => {
    const query = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      systemDark = query.matches;
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  });

  const shownAppearance = $derived(previewAppearance ?? savedAppearance);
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
      return savedAppearance;
    },
    setAppearance(next: Appearance) {
      savedOverride = next;
      if (typeof document !== "undefined") {
        document.cookie = appearanceCookie(next);
        localStorage.setItem("texfolia-theme", next.scheme);
      }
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
