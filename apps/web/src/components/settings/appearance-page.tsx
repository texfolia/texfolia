import { Monitor, Moon, Sun } from "@lucide/solid";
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
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import {
  Select,
  SelectContent,
  SelectList,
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
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  Show,
} from "solid-js";

import { Button } from "~/components/ui/button";
import {
  chooseVariant,
  customSource,
  editCustom,
  seedCustom,
  slotMode,
  slotSource,
  type Appearance,
  type Scheme,
} from "~/lib/editor/themes/appearance";
import {
  isCustomId,
  themeFamilies,
  variantName,
  type SlotId,
  type VariantId,
} from "~/lib/editor/themes/catalog";
import type { Hex } from "~/lib/editor/themes/color";
import { roleGroups, type Mode, type RoleKey } from "~/lib/editor/themes/roles";
import { resolveVariant } from "~/lib/editor/themes/themes";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";
import { editorFontSizes, type Settings } from "~/lib/settings/settings.schema";
import { useTheme } from "~/providers/theme-provider";

import { EditorPreview } from "./editor-preview";
import { SettingsGroup, SettingsItem } from "./settings-frame";
import { TokenRow } from "./theme-token-row";
import { ThemeTransfer } from "./theme-transfer";

import styles from "./appearance-page.module.css";

function presets(mode: Mode) {
  return themeFamilies.flatMap((family) =>
    family.variants
      .filter((variant) => variant.mode === mode)
      .map(({ id }) => ({ value: id, label: variantName(id) })),
  );
}
const presetsByMode = { light: presets("light"), dark: presets("dark") };

const schemes = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const;

const themesByMode: Record<Mode, { value: SlotId; label: string }[]> = {
  light: [{ value: "custom/light", label: "Custom" }, ...presetsByMode.light],
  dark: [{ value: "custom/dark", label: "Custom" }, ...presetsByMode.dark],
};

export function AppearancePage(props: { store: AccountSettingsStore }) {
  const { preview } = useTheme();
  const [settings, setSettings] = createSignal(props.store.get());
  const [draftAppearance, setDraftAppearance] = createSignal<Appearance>();
  const [draftFontSize, setDraftFontSize] = createSignal<number>();
  const [editMode, setEditMode] = createSignal<Mode>(
    settings().appearance.dark === "custom/dark" ? "dark" : "light",
  );
  const [error, setError] = createSignal("");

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

  const customSelected = () =>
    appearance().light === "custom/light" ||
    appearance().dark === "custom/dark";
  async function persist(next: Settings) {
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
    if (isCustomId(id)) setEditMode(slotMode(id));
    updateAppearance(chooseVariant(appearance(), id), true);
  }

  function updateEditor(patch: Partial<ReturnType<typeof editor>>) {
    const current = props.store.get();
    void persist({
      ...current,
      editor: { ...current.editor, ...patch },
    });
  }

  return (
    <div class="grid min-w-0 grid-cols-1 gap-8 sm:gap-10">
      <Show when={error()}>{(message) => <p role="alert">{message()}</p>}</Show>

      <section class="flex flex-wrap items-center justify-between gap-3">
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

      <section class="grid min-w-0 grid-cols-1 gap-4">
        <div class="grid min-w-0 grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-5">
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
          <CustomThemeEditor
            appearance={appearance()}
            mode={editMode()}
            onChange={updateAppearance}
            onSelect={selectVariant}
          />
        </Show>
      </section>

      <SettingsGroup title="Editor">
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
            <span class="text-muted-foreground shrink-0 text-end text-xs tabular-nums">
              {fontSize()} px
            </span>
          </div>
        </SettingsItem>

        <SettingsItem label="Wrap long lines">
          <Switch
            checked={editor().wrapLines}
            onCheckedChange={(wrapLines) => updateEditor({ wrapLines })}
          >
            <SwitchThumb />
          </Switch>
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
          >
            <SwitchThumb />
          </Switch>
        </SettingsItem>
      </SettingsGroup>
    </div>
  );
}

function CustomThemeEditor(props: {
  appearance: Appearance;
  mode: Mode;
  onSelect: (id: SlotId) => void;
  onChange: (next: Appearance, immediate?: boolean) => void;
}) {
  const custom = createMemo(() => seedCustom(props.appearance));
  const customPalettes = createMemo(() => ({
    light: resolveVariant(customSource(custom().light, "light")).colors,
    dark: resolveVariant(customSource(custom().dark, "dark")).colors,
  }));
  const editingVariant = createMemo(() => custom()[props.mode]);
  const editingPalette = createMemo(() => customPalettes()[props.mode]);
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

  function reset(base: VariantId) {
    props.onChange(
      editCustom(props.appearance, props.mode, () => ({ base, colors: {} })),
      true,
    );
  }
  function setColor(key: RoleKey, value?: Hex) {
    const variant = editingVariant();
    const colors = { ...variant.colors };
    if (value) colors[key] = value;
    else delete colors[key];
    props.onChange(
      editCustom(props.appearance, props.mode, () => ({ ...variant, colors })),
      value === undefined,
    );
  }
  return (
    <div class={styles.customPanel}>
      <div class="flex flex-wrap items-center gap-2">
        <SegmentedControl
          class={styles.segmented}
          aria-label="Custom variant mode"
          value={props.mode}
          onValueChange={(next) => {
            if (next === "light" || next === "dark") {
              props.onSelect(next === "light" ? "custom/light" : "custom/dark");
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
            items={presetsByMode[props.mode]}
            onValueChange={(next) => {
              if (next) reset(next);
            }}
          >
            <SelectTrigger aria-label="Start from preset">
              <SelectValue />
            </SelectTrigger>
            <SelectContent class="z-50 max-h-64 overflow-y-auto">
              <SelectList />
            </SelectContent>
          </Select>

          <ThemeTransfer
            palettes={customPalettes()}
            appearance={props.appearance}
            onImport={(next) => props.onChange(next, true)}
          />
          <Button
            variant="ghost"
            size="sm"
            disabled={!hasOverrides()}
            onClick={() => reset(editingVariant().base)}
          >
            Reset
          </Button>
        </div>
      </div>

      <div class="grid grid-cols-1 gap-5">
        <For each={roleGroups}>
          {(group) => (
            <div>
              <h3 class="text-muted-foreground mb-1.5 text-xs font-semibold">
                {group.group}
              </h3>
              <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] gap-x-4 gap-y-1">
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
                      onSetColor={(value) => setColor(role.key, value)}
                      onResetColor={() => setColor(role.key)}
                    />
                  )}
                </For>
              </div>
            </div>
          )}
        </For>
      </div>
    </div>
  );
}
