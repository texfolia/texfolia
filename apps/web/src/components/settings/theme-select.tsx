import {
  ScrollArea,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/solid/scroll-area";
import { For } from "solid-js";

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
} from "~/components/ui/select";
import {
  presetVariant,
  themeFamilies,
  type VariantId,
  variantName,
} from "~/lib/editor/themes/catalog";
import type { Mode } from "~/lib/editor/themes/roles";
import { type ResolvedTheme, resolveVariant } from "~/lib/editor/themes/themes";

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

function ThemeSwatch(props: { colors: ThemeOption["colors"] }) {
  return (
    <span
      class={styles.swatch}
      style={{
        "--swatch-background": props.colors.background,
        "--swatch-foreground": props.colors.foreground,
      }}
    >
      <For
        each={[
          props.colors.primary,
          props.colors.keyword,
          props.colors.string,
          props.colors.type,
        ]}
      >
        {(color) => <span style={{ background: color }} />}
      </For>
    </span>
  );
}

function ThemeItem(props: { option: ThemeOption }) {
  return (
    <SelectItem
      value={props.option.value}
      label={props.option.label}
      class={styles.item}
    >
      <SelectItemIcon>
        <ThemeSwatch colors={props.option.colors} />
      </SelectItemIcon>
      <SelectItemText class="min-w-0 flex-1 truncate">
        {props.option.label}
      </SelectItemText>
      <SelectItemIndicator />
    </SelectItem>
  );
}

export function ThemeSelect(props: {
  mode: Mode;
  label: string;
  value: VariantId | null;
  onValueChange: (id: VariantId) => void;
  onHighlight?: (id: VariantId | null) => void;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Select
      items={optionsByMode[props.mode]}
      value={props.value}
      onValueChange={(id) => {
        if (id) props.onValueChange(id);
      }}
      onHighlight={(id) => props.onHighlight?.(id)}
      onOpenChange={(open) => props.onOpenChange?.(open)}
    >
      <SelectTrigger aria-label={props.label} class={styles.trigger}>
        <SelectValueIcon />
        <SelectValue />
      </SelectTrigger>
      <SelectContent class={styles.content}>
        <SelectInput
          aria-label={`Search ${props.label.toLowerCase()}s`}
          placeholder="Search themes…"
        />
        <SelectEmpty>No matching themes</SelectEmpty>
        <ScrollArea class={styles.scroll}>
          <ScrollAreaViewport>
            <SelectList>
              <For each={optionsByMode[props.mode]}>
                {(option) => <ThemeItem option={option} />}
              </For>
            </SelectList>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar>
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
        </ScrollArea>
      </SelectContent>
    </Select>
  );
}
