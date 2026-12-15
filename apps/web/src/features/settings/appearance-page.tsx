import {
  Copy,
  Download,
  Moon,
  RotateCcw,
  Search,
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
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import { Radio, RadioGroup } from "@ui-sdk/solid/radio";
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
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/solid/slider";
import { Textarea } from "@ui-sdk/solid/textarea";
import { Toggle } from "@ui-sdk/solid/toggle";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
} from "solid-js";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Switch } from "~/components/ui/switch";
import {
  activeMode,
  chooseVariant,
  customSource,
  editCustom,
  exportTheme,
  importTheme,
  seedCustom,
  slotSource,
  type Appearance,
  type Scheme,
} from "~/features/editor/themes/appearance";
import {
  isCustomId,
  themeFamilies,
  variantName,
  type SlotId,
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
import { useTheme } from "~/features/editor/themes/theme-provider";
import { resolveVariant } from "~/features/editor/themes/themes";
import { EditorPreview } from "~/features/settings/editor-preview";
import { SettingsItem } from "~/features/settings/settings-frame";
import type { AccountSettingsStore } from "~/features/settings/settings.functions";
import { editorFontSizes } from "~/features/settings/settings.schema";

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

function TokenTile(props: { palette: Palette }) {
  return (
    <span
      class={styles.tile}
      style={{ background: props.palette.background }}
      aria-hidden="true"
    >
      <span class={styles.stripeRow}>
        <i
          class={styles.stripe}
          style={{ width: "22%", background: props.palette.keyword }}
        />
        <i
          class={styles.stripe}
          style={{ width: "30%", background: props.palette.string }}
        />
      </span>
      <span class={styles.stripeRow}>
        <i
          class={styles.stripe}
          style={{
            width: "14%",
            background: props.palette.foreground,
            opacity: "0.55",
          }}
        />
        <i
          class={styles.stripe}
          style={{ width: "26%", background: props.palette.variable }}
        />
        <i
          class={styles.stripe}
          style={{
            width: "12%",
            background: props.palette.foreground,
            opacity: "0.55",
          }}
        />
      </span>
      <span class={styles.stripeRow}>
        <i
          class={styles.stripe}
          style={{ width: "44%", background: props.palette.comment }}
        />
      </span>
    </span>
  );
}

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

function slotLabel(id: SlotId) {
  return isCustomId(id) ? "Custom" : variantName(id);
}

export function AppearancePage(props: { store: AccountSettingsStore }) {
  const { dark, preview } = useTheme();
  const [settings, setSettings] = createSignal(props.store.get());
  const [draftAppearance, setDraftAppearance] = createSignal<
    Appearance | undefined
  >();
  const [draftFontSize, setDraftFontSize] = createSignal<number | undefined>();
  const [query, setQuery] = createSignal("");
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

  const lightPalette = createMemo(
    () => resolveVariant(slotSource(appearance(), "light")).colors,
  );
  const darkPalette = createMemo(
    () => resolveVariant(slotSource(appearance(), "dark")).colors,
  );
  const activeTheme = createMemo(() => {
    const current = appearance();
    return resolveVariant(
      slotSource(current, activeMode(current.scheme, dark())),
    );
  });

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

  const normalizedQuery = () => query().trim().toLowerCase();
  const showCustom = createMemo(() => {
    const q = normalizedQuery();
    return (
      !q || "custom".includes(q) || "light".includes(q) || "dark".includes(q)
    );
  });
  const filteredFamilies = createMemo(() => {
    const q = normalizedQuery();
    if (!q) return themeFamilies;
    return themeFamilies.filter(
      (family) =>
        family.name.toLowerCase().includes(q) ||
        family.variants.some((variant) =>
          variant.label.toLowerCase().includes(q),
        ),
    );
  });

  return (
    <div class={styles.stack}>
      <Show when={error()}>{(message) => <p role="alert">{message()}</p>}</Show>

      <section class={styles.section}>
        <div class={styles.sectionHeader}>
          <div class={styles.sectionCopy}>
            <h2>Color scheme</h2>
            <p>Follow your system, or always use light or dark.</p>
          </div>
        </div>
        <RadioGroup
          class={styles.schemes}
          aria-label="Color scheme"
          value={appearance().scheme}
          onValueChange={(next) => {
            if (next === "system" || next === "light" || next === "dark") {
              selectScheme(next);
            }
          }}
        >
          <label class={styles.schemeTile}>
            <Radio value="system" />
            <span class={styles.schemeWindow}>
              <TokenTile palette={lightPalette()} />
              <TokenTile palette={darkPalette()} />
            </span>
            System
          </label>
          <label class={styles.schemeTile}>
            <Radio value="light" />
            <span class={styles.schemeWindow}>
              <TokenTile palette={lightPalette()} />
            </span>
            Light
          </label>
          <label class={styles.schemeTile}>
            <Radio value="dark" />
            <span class={styles.schemeWindow}>
              <TokenTile palette={darkPalette()} />
            </span>
            Dark
          </label>
        </RadioGroup>
      </section>

      <section class={styles.section}>
        <div class={styles.sectionHeader}>
          <div class={styles.sectionCopy}>
            <h2>Themes</h2>
            <p>
              Choose one for light and one for dark. They can come from
              different themes.
            </p>
          </div>
          <div class={styles.searchWrap}>
            <Search aria-hidden="true" />
            <Input
              type="search"
              aria-label="Search themes"
              placeholder="Search themes"
              value={query()}
              onValueChange={setQuery}
            />
          </div>
        </div>

        <div class={styles.picks} aria-label="Selected themes">
          <span class={styles.pickChip}>
            <Sun aria-hidden="true" />
            <span
              class={styles.pickSwatch}
              style={{ background: lightPalette().background }}
              aria-hidden="true"
            />
            <span>{slotLabel(appearance().light)}</span>
          </span>
          <span class={styles.pickChip}>
            <Moon aria-hidden="true" />
            <span
              class={styles.pickSwatch}
              style={{ background: darkPalette().background }}
              aria-hidden="true"
            />
            <span>{slotLabel(appearance().dark)}</span>
          </span>
        </div>

        <Show
          when={showCustom() || filteredFamilies().length > 0}
          fallback={
            <p class={styles.emptyState}>No themes match “{query().trim()}”.</p>
          }
        >
          <div class={styles.grid}>
            <Show when={showCustom()}>
              <div class={styles.familyCard}>
                <div class={styles.familyHeader}>
                  <span class={styles.familyName}>Custom</span>
                </div>
                <div class={styles.variants}>
                  <Toggle
                    class={styles.variantButton}
                    aria-label="Custom Light"
                    pressed={appearance().light === "custom/light"}
                    onPressedChange={() => selectVariant("custom/light")}
                  >
                    <span class={styles.variantRect}>
                      <TokenTile palette={customPalettes().light} />
                    </span>
                    <span class={styles.variantLabel}>
                      <Sun aria-hidden="true" />
                      Light
                    </span>
                  </Toggle>
                  <Toggle
                    class={styles.variantButton}
                    aria-label="Custom Dark"
                    pressed={appearance().dark === "custom/dark"}
                    onPressedChange={() => selectVariant("custom/dark")}
                  >
                    <span class={styles.variantRect}>
                      <TokenTile palette={customPalettes().dark} />
                    </span>
                    <span class={styles.variantLabel}>
                      <Moon aria-hidden="true" />
                      Dark
                    </span>
                  </Toggle>
                </div>
              </div>
            </Show>

            <For each={filteredFamilies()}>
              {(family) => (
                <div
                  class={
                    family.variants.length > 3
                      ? `${styles.familyCard} ${styles.familyWide}`
                      : styles.familyCard
                  }
                >
                  <div class={styles.familyHeader}>
                    <span class={styles.familyName}>{family.name}</span>
                  </div>
                  <div class={styles.variants}>
                    <For each={family.variants}>
                      {(variant) => {
                        const palette = resolveVariant(variant).colors;
                        return (
                          <Toggle
                            class={styles.variantButton}
                            aria-label={`${family.name} ${variant.label}`}
                            pressed={appearance()[variant.mode] === variant.id}
                            onPressedChange={() => selectVariant(variant.id)}
                          >
                            <span class={styles.variantRect}>
                              <TokenTile palette={palette} />
                            </span>
                            <span class={styles.variantLabel}>
                              <Show
                                when={variant.mode === "light"}
                                fallback={<Moon aria-hidden="true" />}
                              >
                                <Sun aria-hidden="true" />
                              </Show>
                              {variant.label}
                            </span>
                          </Toggle>
                        );
                      }}
                    </For>
                  </div>
                </div>
              )}
            </For>
          </div>
        </Show>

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
          <EditorPreview
            theme={activeTheme()}
            fontSize={fontSize()}
            wrapLines={editor().wrapLines}
          />
          <div class={styles.editorRows}>
            <Field class={styles.sliderRow}>
              <FieldLabel>Font size</FieldLabel>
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
            </Field>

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
