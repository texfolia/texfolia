import { SelectEmpty, SelectInput, SelectList } from "@ui-sdk/react/select";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "#components/ui/select.tsx";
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
      className="border-foreground/15 inline-flex h-4 shrink-0 items-center gap-0.5 rounded-sm border px-1 *:size-1.5 *:rounded-full"
      aria-hidden="true"
      style={{ background: colors.background }}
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
      <SelectTrigger aria-label={label}>
        {/* `SelectValueIcon` is empty until the list is in the browser. */}
        {chosen && <Swatch colors={chosen.colors} />}
        <SelectValue />
      </SelectTrigger>
      <SelectContent
        alignItemWithTrigger={false}
        className="flex max-h-[min(24rem,var(--available-height))] min-w-64 flex-col overflow-hidden p-0"
      >
        <SelectInput
          aria-label={`Search ${label.toLowerCase()}s`}
          placeholder="Search themes…"
          className="placeholder:text-muted-foreground/72 h-9 shrink-0 border-b bg-transparent px-3 text-sm outline-none"
        />
        <SelectEmpty className="text-muted-foreground px-3 py-2 text-sm">
          No matching themes
        </SelectEmpty>
        <SelectList className="min-h-0 flex-1 overflow-y-auto overscroll-none p-1">
          {options.map(({ value, label, colors }) => (
            <SelectItem key={value} value={value} label={label}>
              <Swatch colors={colors} />
              <span className="truncate">{label}</span>
            </SelectItem>
          ))}
        </SelectList>
      </SelectContent>
    </Select>
  );
}
