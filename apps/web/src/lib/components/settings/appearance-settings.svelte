<script lang="ts">
  import { Field, FieldDescription, FieldLabel } from "@ui-sdk/svelte/field";
  import {
    SegmentedControl,
    SegmentedControlItem,
  } from "@ui-sdk/svelte/segmented-control";

  import EditorPreview from "#lib/components/settings/editor-preview.svelte";
  import ThemeSelect from "#lib/components/settings/theme-select.svelte";
  import {
    type Appearance,
    chooseVariant,
    type Scheme,
    slotSource,
  } from "#lib/editor/themes/appearance.ts";
  import { isVariantId, type VariantId } from "#lib/editor/themes/catalog.ts";
  import type { Mode } from "#lib/editor/themes/roles.ts";
  import { getThemeContext } from "#lib/editor/themes/theme-context.ts";
  import { resolveVariant } from "#lib/editor/themes/themes.ts";

  import styles from "./appearance-page.module.css";

  let {
    editor,
  }: {
    editor: { fontSize: number; wrapLines: boolean };
  } = $props();

  const themeCtx = getThemeContext();

  const schemes = [
    { value: "system", label: "System" },
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
  ] as const;

  let draftAppearance = $state.raw<Appearance | undefined>(undefined);
  let error = $state("");

  const appearance = $derived(draftAppearance ?? themeCtx.appearance);

  const lightVariant = $derived(
    isVariantId(appearance.light) ? appearance.light : null,
  );
  const darkVariant = $derived(
    isVariantId(appearance.dark) ? appearance.dark : null,
  );
  const lightResolved = $derived(
    resolveVariant(slotSource(appearance, "light")),
  );
  const darkResolved = $derived(resolveVariant(slotSource(appearance, "dark")));

  $effect(() => {
    return () => {
      themeCtx.preview(undefined);
    };
  });

  async function updateAppearance(next: Appearance) {
    draftAppearance = next;
    themeCtx.preview(next);
    error = "";
    try {
      const res = await fetch("/api/account/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appearance: next }),
      });
      if (!res.ok) {
        throw new Error("Failed to save");
      }
      themeCtx.setAppearance(next);
      if (draftAppearance === next) {
        draftAppearance = undefined;
        themeCtx.preview(undefined);
      }
    } catch {
      draftAppearance = undefined;
      themeCtx.preview(undefined);
      error = "Could not save appearance settings. Try again.";
    }
  }

  function selectScheme(scheme: Scheme) {
    void updateAppearance({ ...appearance, scheme });
  }

  function selectVariant(id: VariantId) {
    void updateAppearance(chooseVariant(appearance, id));
  }

  function previewVariant(mode: Mode, id: VariantId | null) {
    themeCtx.preview(
      id ? { ...chooseVariant(appearance, id), scheme: mode } : draftAppearance,
    );
  }

  function endPreview() {
    themeCtx.preview(draftAppearance);
  }
</script>

<div class="@container mx-auto w-full max-w-[52rem] text-sm">
  <h1 class="text-2xl font-medium tracking-tight">Appearance</h1>
  <p class="text-muted-foreground mt-1.5 mb-9 text-sm">
    Choose the colors you see in the app and editor.
  </p>

  {#if error}
    <p
      role="alert"
      class="border-border text-destructive mb-4 border-b pb-2 text-sm"
    >
      {error}
    </p>
  {/if}

  <h2 class="mb-3 text-sm font-medium">Visual style</h2>

  <div class="border-divider divide-divider grid divide-y border-t">
    <div class="py-3.5">
      <Field
        class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
      >
        <FieldLabel class="font-medium @lg:col-start-1 @lg:row-start-1">
          Color scheme
        </FieldLabel>
        <FieldDescription
          class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
        >
          Follow your system, or always use the light or dark theme.
        </FieldDescription>
        <div
          class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
        >
          <SegmentedControl
            class={styles.schemes}
            aria-label="Color scheme"
            value={appearance.scheme}
            onValueChange={(next) => {
              if (next === "system" || next === "light" || next === "dark") {
                selectScheme(next);
              }
            }}
          >
            {#each schemes as item (item.value)}
              <SegmentedControlItem value={item.value} title={item.label}>
                <span
                  class={styles.sample}
                  data-mode={item.value}
                  aria-hidden="true"
                >
                  <span></span>
                </span>
                <span class="sr-only">{item.label}</span>
              </SegmentedControlItem>
            {/each}
          </SegmentedControl>
        </div>
      </Field>
    </div>

    <div class="py-3.5">
      <Field
        class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
      >
        <FieldLabel class="font-medium @lg:col-start-1 @lg:row-start-1">
          Light theme
        </FieldLabel>
        <FieldDescription
          class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
        >
          Colors used when the color scheme is light.
        </FieldDescription>
        <div
          class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
        >
          <ThemeSelect
            mode="light"
            label="Light theme"
            value={lightVariant}
            onValueChange={selectVariant}
            onHighlight={(id) => previewVariant("light", id)}
            onOpenChange={(open) => {
              if (!open) endPreview();
            }}
          />
        </div>
      </Field>
    </div>

    <div class="py-3.5">
      <Field
        class="grid gap-y-1 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-x-6"
      >
        <FieldLabel class="font-medium @lg:col-start-1 @lg:row-start-1">
          Dark theme
        </FieldLabel>
        <FieldDescription
          class="text-muted-foreground @lg:col-start-1 @lg:row-start-2"
        >
          Colors used when the color scheme is dark.
        </FieldDescription>
        <div
          class="relative mt-2 flex min-h-10 min-w-0 items-center @lg:col-start-2 @lg:row-span-2 @lg:row-start-1 @lg:mt-0 @lg:w-64 @lg:justify-end"
        >
          <ThemeSelect
            mode="dark"
            label="Dark theme"
            value={darkVariant}
            onValueChange={selectVariant}
            onHighlight={(id) => previewVariant("dark", id)}
            onOpenChange={(open) => {
              if (!open) endPreview();
            }}
          />
        </div>
      </Field>
    </div>
  </div>

  <div class="@container mt-6">
    <div class="grid min-w-0 grid-cols-1 gap-5 @xl:grid-cols-2">
      <EditorPreview
        theme={lightResolved}
        fontSize={editor.fontSize}
        wrapLines={editor.wrapLines}
      />
      <EditorPreview
        theme={darkResolved}
        fontSize={editor.fontSize}
        wrapLines={editor.wrapLines}
      />
    </div>
  </div>
</div>
