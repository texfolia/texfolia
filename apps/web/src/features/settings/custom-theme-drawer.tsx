import { Copy, Download, Moon, RotateCcw, Sun, Upload } from "@lucide/solid";
import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerEyeDropper,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatch,
  ColorPickerSwatches,
  ColorPickerSwatchItem,
} from "@ui-sdk/solid/color-picker";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from "@ui-sdk/solid/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { Textarea } from "@ui-sdk/solid/textarea";
import { createMemo, createSignal, For, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import {
  customSource,
  editCustom,
  exportTheme,
  importTheme,
  seedCustom,
  type Appearance,
} from "~/features/editor/themes/appearance";
import {
  themeFamilies,
  variantName,
  type VariantId,
} from "~/features/editor/themes/catalog";
import { contrast, hex, isHex, type Hex } from "~/features/editor/themes/color";
import {
  roleGroups,
  type Mode,
  type Palette,
  type Role,
  type RoleKey,
} from "~/features/editor/themes/roles";
import { resolveVariant } from "~/features/editor/themes/themes";

import styles from "~/styles/appearance.module.css";
import controlStyles from "~/styles/controls.module.css";

const presetsByMode: Record<Mode, { value: VariantId; label: string }[]> = {
  light: themeFamilies.flatMap((family) =>
    family.variants
      .filter((variant) => variant.mode === "light")
      .map((variant) => ({
        value: variant.id,
        label: variantName(variant.id),
      })),
  ),
  dark: themeFamilies.flatMap((family) =>
    family.variants
      .filter((variant) => variant.mode === "dark")
      .map((variant) => ({
        value: variant.id,
        label: variantName(variant.id),
      })),
  ),
};

const alphaRoles = new Set<RoleKey>(["selection", "selectionMatch"]);

function TokenRow(props: {
  role: Role;
  palette: Palette;
  overridden: boolean;
  swatches: readonly Hex[];
  onSetColor: (value: Hex) => void;
  onResetColor: () => void;
}) {
  const color = () => props.palette[props.role.key];
  const lowContrast = createMemo(() => {
    const check = props.role.contrast;
    if (!check) return undefined;
    const against = props.palette[check.against ?? "background"];
    const ratio = contrast(color(), against);
    return ratio < check.minimum ? ratio : undefined;
  });

  return (
    <div class={styles.tokenRow}>
      <span class={styles.tokenLabel}>
        <span>{props.role.label}</span>
        <Show when={props.role.sample}>
          {(sample) => (
            <code class={styles.tokenSample} style={{ color: color() }}>
              {sample()}
            </code>
          )}
        </Show>
      </span>
      <span class={styles.tokenMeta}>
        <Show when={lowContrast()}>
          {(ratio) => (
            <span
              class={styles.contrastWarn}
              title={`Contrast ratio ${ratio().toFixed(1)}:1 is below ${props.role.contrast!.minimum}:1`}
            >
              {ratio().toFixed(1)}:1
            </span>
          )}
        </Show>
        <span class={styles.tokenHex}>{color()}</span>
      </span>
      <Show
        when={props.overridden}
        fallback={<span class={styles.tokenAuto}>Auto</span>}
      >
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Reset ${props.role.label} to auto`}
          onClick={props.onResetColor}
        >
          <RotateCcw aria-hidden="true" class="size-3" />
        </Button>
      </Show>
      <ColorPicker
        aria-label={props.role.label}
        format="hex"
        value={color()}
        onValueChange={(next) => {
          const normalized = next.toLowerCase();
          if (isHex(normalized)) props.onSetColor(hex(normalized));
        }}
      >
        <Popover>
          <PopoverTrigger
            class={styles.swatchTrigger}
            style={{ background: color() }}
            aria-label={`Edit ${props.role.label} color`}
          />
          <PopoverContent
            class={styles.pickerPopover}
            side="left"
            align="center"
            sideOffset={8}
          >
            <PopoverTitle class="text-xs font-medium">
              {props.role.label}
            </PopoverTitle>
            <ColorPickerArea>
              <ColorPickerAreaThumb />
            </ColorPickerArea>
            <ColorPickerSlider channel="hue">
              <ColorPickerSliderThumb />
            </ColorPickerSlider>
            <Show when={alphaRoles.has(props.role.key)}>
              <ColorPickerSlider channel="alpha">
                <ColorPickerSliderThumb />
              </ColorPickerSlider>
            </Show>
            <div class={styles.pickerRow}>
              <ColorPickerSwatch />
              <ColorPickerInput aria-label={`${props.role.label} hex`} />
              <ColorPickerEyeDropper
                aria-label={`Pick ${props.role.label} from screen`}
              />
            </div>
            <ColorPickerSwatches
              class={styles.pickerSwatches}
              aria-label={`Theme colors for ${props.role.label}`}
            >
              <For each={props.swatches}>
                {(swatch) => <ColorPickerSwatchItem value={swatch} />}
              </For>
            </ColorPickerSwatches>
          </PopoverContent>
        </Popover>
      </ColorPicker>
    </div>
  );
}

export function CustomThemeDrawer(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  appearance: Appearance;
  onChange: (next: Appearance, immediate?: boolean) => void;
}) {
  const [importOpen, setImportOpen] = createSignal(false);
  const [importText, setImportText] = createSignal("");
  const [importError, setImportError] = createSignal("");
  const [exportStatus, setExportStatus] = createSignal("");
  let fileInput: HTMLInputElement | undefined;

  const custom = createMemo(() => seedCustom(props.appearance));
  const variant = createMemo(() => custom()[props.mode]);
  const palette = createMemo(
    () => resolveVariant(customSource(variant(), props.mode)).colors,
  );
  const swatches = createMemo(() => {
    const p = palette();
    const candidates: Hex[] = [
      p.background,
      p.foreground,
      p.accent,
      p.surface,
      p.muted,
      p.command,
      p.environment,
      p.math,
      p.argument,
      p.comment,
      p.danger,
      p.success,
    ];
    return [...new Set(candidates)];
  });

  function switchMode(next: Mode) {
    props.onModeChange(next);
    const current = props.appearance;
    const seeded = seedCustom(current);
    props.onChange(
      {
        ...current,
        scheme: current.scheme === "system" ? "system" : next,
        [next]: `custom/${next}`,
        custom: seeded,
      },
      true,
    );
  }

  function changeBase(baseId: VariantId) {
    props.onChange(
      editCustom(props.appearance, props.mode, () => ({
        base: baseId,
        colors: {},
      })),
      true,
    );
  }

  function setRoleColor(key: RoleKey, value: Hex) {
    props.onChange(
      editCustom(props.appearance, props.mode, (current) => ({
        ...current,
        colors: { ...current.colors, [key]: value },
      })),
    );
  }

  function resetRoleColor(key: RoleKey) {
    props.onChange(
      editCustom(props.appearance, props.mode, (current) => {
        const colors = { ...current.colors };
        delete colors[key];
        return { ...current, colors };
      }),
      true,
    );
  }

  function resetAll() {
    props.onChange(
      editCustom(props.appearance, props.mode, (current) => ({
        base: current.base,
        colors: {},
      })),
      true,
    );
  }

  function exportJson() {
    const both = custom();
    return exportTheme({
      light: resolveVariant(customSource(both.light, "light")).colors,
      dark: resolveVariant(customSource(both.dark, "dark")).colors,
    });
  }

  function downloadExport() {
    const blob = new Blob([exportJson()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "texfolia-theme.json";
    link.click();
    URL.revokeObjectURL(url);
    setExportStatus("Downloaded texfolia-theme.json");
  }

  async function copyExport() {
    try {
      await navigator.clipboard.writeText(exportJson());
      setExportStatus("Copied theme JSON");
    } catch {
      setExportStatus("Could not copy to clipboard");
    }
  }

  function applyImport(text: string) {
    const parsed = importTheme(text);
    if (!parsed) {
      setImportError("Not a valid Texfolia theme JSON file.");
      return;
    }
    setImportError("");
    setImportText("");
    setImportOpen(false);
    props.onChange(
      {
        ...props.appearance,
        light: "custom/light",
        dark: "custom/dark",
        custom: parsed,
      },
      true,
    );
  }

  async function onFileSelected(file: File | undefined) {
    if (!file) return;
    applyImport(await file.text());
  }

  const hasOverrides = () => Object.keys(variant().colors).length > 0;

  return (
    <Drawer
      side="right"
      modal={false}
      open={props.open}
      onOpenChange={props.onOpenChange}
    >
      <DrawerContent class={styles.drawerContent}>
        <header class={styles.drawerHeader}>
          <DrawerTitle>Custom theme</DrawerTitle>
          <DrawerClose
            class={controlStyles.button}
            data-variant="ghost"
            data-size="sm"
          >
            Done
          </DrawerClose>
        </header>

        <div class={styles.drawerBar}>
          <SegmentedControl
            class={styles.segmented}
            aria-label="Custom variant mode"
            value={props.mode}
            onValueChange={(next) => {
              if (next === "light" || next === "dark") switchMode(next);
            }}
          >
            <SegmentedControlIndicator />
            <SegmentedControlItem value="light">
              <Sun aria-hidden="true" />
              Light
            </SegmentedControlItem>
            <SegmentedControlItem value="dark">
              <Moon aria-hidden="true" />
              Dark
            </SegmentedControlItem>
          </SegmentedControl>

          <div class={styles.drawerActions}>
            <Select
              value={variant().base}
              items={presetsByMode[props.mode]}
              onValueChange={(next) => {
                if (next) changeBase(next);
              }}
            >
              <SelectTrigger aria-label="Start from preset">
                <SelectValue />
              </SelectTrigger>
              <SelectContent class="z-50 max-h-64 overflow-y-auto">
                <For each={presetsByMode[props.mode]}>
                  {(item) => (
                    <SelectItem value={item.value}>{item.label}</SelectItem>
                  )}
                </For>
              </SelectContent>
            </Select>

            <Popover open={importOpen()} onOpenChange={setImportOpen}>
              <PopoverTrigger
                class={controlStyles.button}
                data-variant="outline"
                data-size="sm"
              >
                <Upload aria-hidden="true" class="size-3.5" />
                Import
              </PopoverTrigger>
              <PopoverContent
                class={styles.ioPopover}
                side="bottom"
                align="end"
                sideOffset={6}
              >
                <PopoverTitle class="text-xs font-medium">
                  Import theme JSON
                </PopoverTitle>
                <input
                  ref={(element) => {
                    fileInput = element;
                  }}
                  type="file"
                  accept="application/json,.json"
                  class="hidden"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    void onFileSelected(file);
                  }}
                />
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => fileInput?.click()}
                >
                  Choose JSON file
                </Button>
                <Textarea
                  class={styles.ioTextarea}
                  aria-label="Theme JSON"
                  placeholder='Paste {"texfolia":"theme","version":1,...}'
                  value={importText()}
                  onValueChange={setImportText}
                />
                <Show when={importError()}>
                  {(message) => (
                    <p role="alert" class="text-destructive text-xs">
                      {message()}
                    </p>
                  )}
                </Show>
                <Button
                  size="sm"
                  onClick={() => applyImport(importText())}
                  disabled={!importText().trim()}
                >
                  Apply JSON
                </Button>
              </PopoverContent>
            </Popover>

            <Popover
              onOpenChange={(open) => {
                if (!open) setExportStatus("");
              }}
            >
              <PopoverTrigger
                class={controlStyles.button}
                data-variant="outline"
                data-size="sm"
              >
                <Download aria-hidden="true" class="size-3.5" />
                Export
              </PopoverTrigger>
              <PopoverContent
                class={styles.ioPopover}
                side="bottom"
                align="end"
                sideOffset={6}
              >
                <PopoverTitle class="text-xs font-medium">
                  Export custom theme
                </PopoverTitle>
                <div class="flex gap-2">
                  <Button variant="outline" size="sm" onClick={downloadExport}>
                    <Download aria-hidden="true" class="size-3.5" />
                    Download JSON
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void copyExport()}
                  >
                    <Copy aria-hidden="true" class="size-3.5" />
                    Copy JSON
                  </Button>
                </div>
                <Show when={exportStatus()}>
                  {(note) => (
                    <p role="status" class={styles.statusNote}>
                      {note()}
                    </p>
                  )}
                </Show>
              </PopoverContent>
            </Popover>

            <Button
              variant="ghost"
              size="sm"
              disabled={!hasOverrides()}
              onClick={resetAll}
            >
              Reset
            </Button>
          </div>
        </div>

        <div class={styles.tokenList}>
          <For each={roleGroups}>
            {(group) => (
              <section>
                <h3 class={styles.tokenGroupTitle}>{group.group}</h3>
                <For each={group.roles}>
                  {(role) => (
                    <TokenRow
                      role={role}
                      palette={palette()}
                      overridden={Object.hasOwn(variant().colors, role.key)}
                      swatches={swatches()}
                      onSetColor={(value) => setRoleColor(role.key, value)}
                      onResetColor={() => resetRoleColor(role.key)}
                    />
                  )}
                </For>
              </section>
            )}
          </For>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
