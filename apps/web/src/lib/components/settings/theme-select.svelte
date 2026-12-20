<script lang="ts">
  import { Check, ChevronDown } from "@lucide/svelte";
  import {
    ScrollArea,
    ScrollAreaScrollbar,
    ScrollAreaThumb,
    ScrollAreaViewport,
  } from "@ui-sdk/svelte/scroll-area";
  import {
    Select,
    SelectContent,
    SelectEmpty,
    SelectInput,
    SelectItem,
    SelectItemIcon,
    SelectItemIndicator,
    SelectItemText,
    SelectList,
    SelectTrigger,
    SelectValue,
    SelectValueIcon,
  } from "@ui-sdk/svelte/select";

  import {
    presetVariant,
    themeFamilies,
    type VariantId,
    variantName,
  } from "#lib/editor/themes/catalog.ts";
  import type { Mode } from "#lib/editor/themes/roles.ts";
  import {
    type ResolvedTheme,
    resolveVariant,
  } from "#lib/editor/themes/themes.ts";

  import styles from "./theme-select.module.css";

  type ThemeOption = {
    value: VariantId;
    label: string;
    colors: ResolvedTheme["colors"];
  };

  function themeOptions(mode: Mode): ThemeOption[] {
    return themeFamilies.flatMap((family) =>
      family.variants
        .filter((variant) => variant.mode === mode)
        .map(({ id }) => ({
          value: id,
          label: variantName(id),
          colors: resolveVariant(presetVariant(id)).colors,
        })),
    );
  }

  const optionsByMode: Record<Mode, ThemeOption[]> = {
    light: themeOptions("light"),
    dark: themeOptions("dark"),
  };

  let {
    mode,
    label,
    value,
    onValueChange,
    onHighlight,
    onOpenChange,
  }: {
    mode: Mode;
    label: string;
    value: VariantId | null;
    onValueChange: (id: VariantId) => void;
    onHighlight?: (id: VariantId | null) => void;
    onOpenChange?: (open: boolean) => void;
  } = $props();

  const options = $derived(optionsByMode[mode]);
</script>

<Select
  items={options}
  {value}
  onValueChange={(id) => {
    if (id) onValueChange(id as VariantId);
  }}
  onHighlight={(id) => onHighlight?.((id as VariantId | null) ?? null)}
  onOpenChange={(open) => onOpenChange?.(open)}
>
  <SelectTrigger aria-label={label} class={styles.trigger}>
    <SelectValueIcon />
    <SelectValue />
    <ChevronDown class="size-3.5 shrink-0 opacity-60" aria-hidden="true" />
  </SelectTrigger>
  <SelectContent class={styles.content}>
    <SelectInput
      aria-label={`Search ${label.toLowerCase()}s`}
      placeholder="Search themes…"
    />
    <SelectEmpty>No matching themes</SelectEmpty>
    <ScrollArea class={styles.scroll}>
      <ScrollAreaViewport>
        <SelectList>
          {#each options as option (option.value)}
            <SelectItem
              value={option.value}
              label={option.label}
              class={styles.item}
            >
              <SelectItemIcon>
                <span
                  class={styles.swatch}
                  style="--swatch-background: {option.colors
                    .background}; --swatch-foreground: {option.colors
                    .foreground};"
                >
                  <span style="background: {option.colors.primary}"></span>
                  <span style="background: {option.colors.keyword}"></span>
                  <span style="background: {option.colors.string}"></span>
                  <span style="background: {option.colors.type}"></span>
                </span>
              </SelectItemIcon>
              <SelectItemText class="min-w-0 flex-1 truncate">
                {option.label}
              </SelectItemText>
              <SelectItemIndicator>
                <Check class="size-3.5" aria-hidden="true" />
              </SelectItemIndicator>
            </SelectItem>
          {/each}
        </SelectList>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar>
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  </SelectContent>
</Select>
