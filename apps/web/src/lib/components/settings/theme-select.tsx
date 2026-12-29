import {
  ScrollArea,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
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
  SelectValue,
} from "@ui-sdk/react/select";
import { Check } from "lucide-react";
import type { CSSProperties } from "react";

import {
  isVariantId,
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

import { Trigger } from "../ui/select.tsx";

import styles from "./theme-select.module.css";

const themeOptions = (mode: Mode) =>
  themeFamilies.flatMap((family) =>
    family.variants
      .filter((variant) => variant.mode === mode)
      .map(({ id }) => ({
        value: id,
        label: variantName(id),
        colors: resolveVariant(presetVariant(id)).colors,
      })),
  );

const optionsByMode = {
  light: themeOptions("light"),
  dark: themeOptions("dark"),
};

const chips = ["primary", "keyword", "string", "type"] as const;

function Swatch({ colors }: Pick<ResolvedTheme, "colors">) {
  return (
    <span
      className={styles.swatch}
      aria-hidden="true"
      style={
        {
          "--swatch-background": colors.background,
          "--swatch-foreground": colors.foreground,
        } as CSSProperties
      }
    >
      {chips.map((role) => (
        <span key={role} style={{ background: colors[role] }} />
      ))}
    </span>
  );
}

export function ThemeSelect({
  mode,
  label,
  value,
  onValueChange,
  onHighlight,
  onClose,
}: {
  mode: Mode;
  label: string;
  value: VariantId | null;
  onValueChange: (id: VariantId) => void;
  onHighlight: (id: VariantId | null) => void;
  onClose: () => void;
}) {
  const options = optionsByMode[mode];
  const chosen = options.find((option) => option.value === value);
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(id) => {
        if (isVariantId(id)) onValueChange(id);
      }}
      onHighlight={(id) => onHighlight(isVariantId(id) ? id : null)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Trigger aria-label={label} className={styles.trigger}>
        {/* `SelectValueIcon` is empty until the list is in the browser. */}
        {chosen && <Swatch colors={chosen.colors} />}
        <SelectValue />
      </Trigger>
      <SelectContent className={styles.content}>
        <SelectInput
          aria-label={`Search ${label.toLowerCase()}s`}
          placeholder="Search themes…"
        />
        <SelectEmpty>No matching themes</SelectEmpty>
        <ScrollArea className={styles.scroll}>
          <ScrollAreaViewport>
            <SelectList>
              {options.map(({ value, label, colors }) => (
                <SelectItem
                  key={value}
                  value={value}
                  label={label}
                  className={styles.item}
                >
                  <SelectItemIcon>
                    <Swatch colors={colors} />
                  </SelectItemIcon>
                  <SelectItemText className="min-w-0 flex-1 truncate">
                    {label}
                  </SelectItemText>
                  <SelectItemIndicator>
                    <Check className="size-3.5" aria-hidden="true" />
                  </SelectItemIndicator>
                </SelectItem>
              ))}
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
