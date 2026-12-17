import {
  Copy,
  Download,
  Monitor,
  Moon,
  RotateCcw,
  Sun,
  Upload,
} from "@lucide/solid";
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
  Combobox,
  ComboboxLabel,
  ComboboxInput,
  ComboboxTrigger,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxList,
} from "@ui-sdk/solid/combobox";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/solid/slider";
import { Textarea } from "@ui-sdk/solid/textarea";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
} from "solid-js";

import { EditorPreview } from "~/components/settings/editor-preview";
import { SettingsItem } from "~/components/settings/settings-frame";
import { Button } from "~/components/ui/button";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import { Switch } from "~/components/ui/switch";
import {
  chooseVariant,
  customSource,
  editCustom,
  exportTheme,
  importTheme,
  seedCustom,
  slotSource,
  type Appearance,
  type Scheme,
} from "~/lib/editor/themes/appearance";
import {
  themeFamilies,
  variantName,
  type SlotId,
  type VariantId,
} from "~/lib/editor/themes/catalog";
import { contrast, hex, isHex, type Hex } from "~/lib/editor/themes/color";
import {
  roleGroups,
  type Mode,
  type Palette,
  type Role,
  type RoleKey,
} from "~/lib/editor/themes/roles";
import { resolveVariant } from "~/lib/editor/themes/themes";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";
import { editorFontSizes } from "~/lib/settings/settings.schema";
import { useTheme } from "~/providers/theme-provider";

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

const schemes = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const;

const themesByMode: Record<Mode, { value: SlotId; label: string }[]> = {
  light: [{ value: "custom/light", label: "Custom" }, ...presetsByMode.light],
  dark: [{ value: "custom/dark", label: "Custom" }, ...presetsByMode.dark],
};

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
        class={styles.tokenPicker}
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
            side="bottom"
            align="end"
            sideOffset={6}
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

export function AppearancePage(props: { store: AccountSettingsStore }) {
  const { preview } = useTheme();
  const [settings, setSettings] = createSignal(props.store.get());
  const [draftAppearance, setDraftAppearance] = createSignal<
    Appearance | undefined
  >();
  const [draftFontSize, setDraftFontSize] = createSignal<number | undefined>();
  const [editMode, setEditMode] = createSignal<Mode>("light");
  const [importOpen, setImportOpen] = createSignal(false);
  const [importText, setImportText] = createSignal("");
  const [importError, setImportError] = createSignal("");
  const [exportStatus, setExportStatus] = createSignal("");
  const [error, setError] = createSignal("");

  let fileInput: HTMLInputElement | undefined;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  createEffect(
    () => props.store,
    (store) => {
      setSettings(store.get());
      return store.subscribe(() => setSettings(store.get()));
    },
  );

  onCleanup(() => {
    if (saveTimer !== undefined) clearTimeout(saveTimer);
    preview(undefined);
  });

  const appearance = () => draftAppearance() ?? settings().appearance;
  const editor = () => settings().editor;
  const fontSize = () => draftFontSize() ?? editor().fontSize;

  const custom = createMemo(() => seedCustom(appearance()));
  const customPalettes = createMemo(() => ({
    light: resolveVariant(customSource(custom().light, "light")).colors,
    dark: resolveVariant(customSource(custom().dark, "dark")).colors,
  }));
  const customSelected = () =>
    appearance().light === "custom/light" ||
    appearance().dark === "custom/dark";
  const editingVariant = createMemo(() => custom()[editMode()]);
  const editingPalette = createMemo(() => customPalettes()[editMode()]);
  const editingSwatches = createMemo(() => {
    const p = editingPalette();
    return [
      ...new Set<Hex>([
        p.background,
        p.foreground,
        p.primary,
        p.muted,
        p.mutedForeground,
        p.destructive,
        p.keyword,
        p.type,
        p.variable,
        p.string,
        p.number,
        p.comment,
      ]),
    ];
  });
  const hasOverrides = () => Object.keys(editingVariant().colors).length > 0;

  async function persist(
    next: typeof settings extends () => infer T ? T : never,
  ) {
    setError("");
    try {
      await props.store.save(next);
      if (draftAppearance() === next.appearance) {
        setDraftAppearance(undefined);
        preview(undefined);
      }
      if (draftFontSize() === next.editor.fontSize) {
        setDraftFontSize(undefined);
      }
    } catch {
      setError("Could not save appearance settings. Try again.");
    }
  }

  function updateAppearance(next: Appearance, immediate = false) {
    setDraftAppearance(next);
    preview(next);
    if (saveTimer !== undefined) {
      clearTimeout(saveTimer);
      saveTimer = undefined;
    }
    const commit = () => {
      void persist({ ...props.store.get(), appearance: next });
    };
    if (immediate) commit();
    else saveTimer = setTimeout(commit, 250);
  }

  function selectScheme(scheme: Scheme) {
    updateAppearance({ ...appearance(), scheme }, true);
  }

  function selectVariant(id: SlotId) {
    if (id === "custom/light") setEditMode("light");
    else if (id === "custom/dark") setEditMode("dark");
    updateAppearance(chooseVariant(appearance(), id), true);
  }

  function switchCustomMode(next: Mode) {
    setEditMode(next);
    const current = appearance();
    updateAppearance(
      {
        ...current,
        scheme: current.scheme === "system" ? "system" : next,
        [next]: `custom/${next}`,
        custom: seedCustom(current),
      },
      true,
    );
  }

  function changeBase(baseId: VariantId) {
    updateAppearance(
      editCustom(appearance(), editMode(), () => ({
        base: baseId,
        colors: {},
      })),
      true,
    );
  }

  function setRoleColor(key: RoleKey, value: Hex) {
    updateAppearance(
      editCustom(appearance(), editMode(), (current) => ({
        ...current,
        colors: { ...current.colors, [key]: value },
      })),
    );
  }

  function resetRoleColor(key: RoleKey) {
    updateAppearance(
      editCustom(appearance(), editMode(), (current) => {
        const colors = { ...current.colors };
        delete colors[key];
        return { ...current, colors };
      }),
      true,
    );
  }

  function resetCustomMode() {
    updateAppearance(
      editCustom(appearance(), editMode(), (current) => ({
        base: current.base,
        colors: {},
      })),
      true,
    );
  }

  function exportJson() {
    return exportTheme(customPalettes());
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
    updateAppearance(
      {
        ...appearance(),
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

  function updateEditor(patch: Partial<ReturnType<typeof editor>>) {
    const current = props.store.get();
    void persist({
      ...current,
      editor: { ...current.editor, ...patch },
    });
  }

  return (
    <div class={styles.stack}>
      <Show when={error()}>{(message) => <p role="alert">{message()}</p>}</Show>

      <section class={styles.sectionHeader}>
        <h2>Color scheme</h2>
        <SegmentedControl
          class={styles.schemes}
          aria-label="Color scheme"
          value={appearance().scheme}
          onValueChange={(next) => {
            if (next === "system" || next === "light" || next === "dark") {
              selectScheme(next);
            }
          }}
        >
          <SegmentedControlIndicator />
          <For each={schemes}>
            {(scheme) => (
              <SegmentedControlItem value={scheme.value}>
                <scheme.icon aria-hidden="true" />
                {scheme.label}
              </SegmentedControlItem>
            )}
          </For>
        </SegmentedControl>
      </section>

      <section class={styles.section}>
        <div class={styles.themePair}>
          <For each={["light", "dark"] as const}>
            {(mode) => {
              const label = mode === "light" ? "Light theme" : "Dark theme";
              const theme = createMemo(() =>
                resolveVariant(slotSource(appearance(), mode)),
              );
              return (
                <div class={styles.themeChoice}>
                  <Combobox
                    items={themesByMode[mode]}
                    value={appearance()[mode]}
                    onValueChange={(id) => {
                      if (id) selectVariant(id);
                    }}
                  >
                    <ComboboxLabel>{label}</ComboboxLabel>
                    <div>
                      <ComboboxInput placeholder="Search themes" />
                      <ComboboxTrigger aria-label={`Show ${mode} themes`} />
                    </div>
                    <ComboboxContent>
                      <ComboboxEmpty>No matching themes</ComboboxEmpty>
                      <ComboboxList />
                    </ComboboxContent>
                  </Combobox>
                  <EditorPreview
                    theme={theme()}
                    fontSize={fontSize()}
                    wrapLines={editor().wrapLines}
                  />
                </div>
              );
            }}
          </For>
        </div>

        <Show when={customSelected()}>
          <div class={styles.customPanel}>
            <div class={styles.customBar}>
              <SegmentedControl
                class={styles.segmented}
                aria-label="Custom variant mode"
                value={editMode()}
                onValueChange={(next) => {
                  if (next === "light" || next === "dark") {
                    switchCustomMode(next);
                  }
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

              <div class={styles.customActions}>
                <Select
                  value={editingVariant().base}
                  items={presetsByMode[editMode()]}
                  onValueChange={(next) => {
                    if (next) changeBase(next);
                  }}
                >
                  <SelectTrigger aria-label="Start from preset">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent class="z-50 max-h-64 overflow-y-auto">
                    <For each={presetsByMode[editMode()]}>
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
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={downloadExport}
                      >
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
                  onClick={resetCustomMode}
                >
                  Reset
                </Button>
              </div>
            </div>

            <div class={styles.tokenGroups}>
              <For each={roleGroups}>
                {(group) => (
                  <div>
                    <h3 class={styles.tokenGroupTitle}>{group.group}</h3>
                    <div class={styles.tokenGrid}>
                      <For each={group.roles}>
                        {(role) => (
                          <TokenRow
                            role={role}
                            palette={editingPalette()}
                            overridden={Object.hasOwn(
                              editingVariant().colors,
                              role.key,
                            )}
                            swatches={editingSwatches()}
                            onSetColor={(value) =>
                              setRoleColor(role.key, value)
                            }
                            onResetColor={() => resetRoleColor(role.key)}
                          />
                        )}
                      </For>
                    </div>
                  </div>
                )}
              </For>
            </div>
          </div>
        </Show>
      </section>

      <section class={styles.section}>
        <div class={styles.sectionHeader}>
          <div class={styles.sectionCopy}>
            <h2>Editor</h2>
          </div>
        </div>
        <div class={styles.editorCard}>
          <div class={styles.editorRows}>
            <SettingsItem label="Font size">
              <div class={styles.sliderControlWrap}>
                <Slider
                  min={editorFontSizes.min}
                  max={editorFontSizes.max}
                  step={1}
                  value={fontSize()}
                  onValueChange={(next) => {
                    if (typeof next === "number") setDraftFontSize(next);
                  }}
                  onValueCommit={(next) => {
                    if (typeof next === "number") {
                      updateEditor({ fontSize: next });
                    }
                  }}
                >
                  <SliderControl>
                    <SliderTrack>
                      <SliderIndicator />
                      <SliderThumb aria-label="Font size" />
                    </SliderTrack>
                  </SliderControl>
                </Slider>
                <span class={styles.sliderValue}>{fontSize()} px</span>
              </div>
            </SettingsItem>

            <SettingsItem label="Wrap long lines">
              <Switch
                checked={editor().wrapLines}
                onCheckedChange={(wrapLines) => updateEditor({ wrapLines })}
              />
            </SettingsItem>

            <SettingsItem
              label="Inline equation preview"
              description="Show rendered math next to the equation under your cursor."
            >
              <Switch
                checked={editor().equationPreview}
                onCheckedChange={(equationPreview) =>
                  updateEditor({ equationPreview })
                }
              />
            </SettingsItem>
          </div>
        </div>
      </section>
    </div>
  );
}
