import { Moon, Search, Sun } from "@lucide/solid";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Radio, RadioGroup } from "@ui-sdk/solid/radio";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@ui-sdk/solid/slider";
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
} from "~/features/editor/themes/catalog";
import type { Mode, Palette } from "~/features/editor/themes/roles";
import { useTheme } from "~/features/editor/themes/theme-provider";
import { resolveVariant } from "~/features/editor/themes/themes";
import { CustomThemeDrawer } from "~/features/settings/custom-theme-drawer";
import { EditorPreview } from "~/features/settings/editor-preview";
import { SettingsItem } from "~/features/settings/settings-frame";
import type { AccountSettingsStore } from "~/features/settings/settings.functions";
import { editorFontSizes } from "~/features/settings/settings.schema";

import styles from "~/styles/appearance.module.css";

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
          style={{ width: "22%", background: props.palette.command }}
        />
        <i
          class={styles.stripe}
          style={{ width: "30%", background: props.palette.argument }}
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
          style={{ width: "26%", background: props.palette.math }}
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
  const [drawerOpen, setDrawerOpen] = createSignal(false);
  const [editMode, setEditMode] = createSignal<Mode>("light");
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

  const customPalettes = createMemo(() => {
    const custom = seedCustom(appearance());
    return {
      light: resolveVariant(customSource(custom.light, "light")).colors,
      dark: resolveVariant(customSource(custom.dark, "dark")).colors,
    };
  });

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
    updateAppearance(chooseVariant(appearance(), id), true);
  }

  function openCustomDrawer() {
    const mode = activeMode(appearance().scheme, dark());
    setEditMode(mode);
    setDrawerOpen(true);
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
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={openCustomDrawer}
                  >
                    Edit colors
                  </Button>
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

      <CustomThemeDrawer
        open={drawerOpen()}
        onOpenChange={setDrawerOpen}
        mode={editMode()}
        onModeChange={setEditMode}
        appearance={appearance()}
        onChange={updateAppearance}
      />
    </div>
  );
}
