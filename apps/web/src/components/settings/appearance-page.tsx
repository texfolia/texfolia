import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { createEffect, createSignal, For, onCleanup } from "solid-js";

import {
  type Appearance,
  chooseVariant,
  type Scheme,
  slotSource,
} from "~/lib/editor/themes/appearance";
import { isVariantId, type VariantId } from "~/lib/editor/themes/catalog";
import type { Mode } from "~/lib/editor/themes/roles";
import { resolveVariant } from "~/lib/editor/themes/themes";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";
import { defaultSettings, type Settings } from "~/lib/settings/settings.schema";
import { useTheme } from "~/providers/theme-provider";

import { EditorPreview } from "./editor-preview";
import { ThemeSelect } from "./theme-select";

import styles from "./appearance-page.module.css";

const schemes = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

export function useAppearanceControls(
  store: () => AccountSettingsStore | undefined,
) {
  const { appearance: savedAppearance, preview } = useTheme();
  const [settings, setSettings] = createSignal<Settings>(defaultSettings);
  const [draftAppearance, setDraftAppearance] = createSignal<Appearance>();

  const [error, setError] = createSignal("");

  createEffect(store, (current) => {
    if (!current) return;
    setSettings(current.get());
    return current.subscribe(() => setSettings(current.get()));
  });

  onCleanup(() => {
    queueMicrotask(() => preview(undefined));
  });

  const appearance = () => draftAppearance() ?? savedAppearance();
  const editor = () => settings().editor;

  async function persist(next: Settings) {
    const current = store();
    if (!current) return;
    setError("");
    try {
      await current.save(next);
      if (draftAppearance() === next.appearance) {
        setDraftAppearance(undefined);
        preview(undefined);
      }
    } catch {
      setDraftAppearance(undefined);
      preview(undefined);
      setError("Could not save appearance settings. Try again.");
    }
  }

  function updateAppearance(next: Appearance) {
    setDraftAppearance(next);
    preview(next);
    void persist({ ...settings(), appearance: next });
  }

  function selectScheme(scheme: Scheme) {
    updateAppearance({ ...appearance(), scheme });
  }

  function selectVariant(id: VariantId) {
    updateAppearance(chooseVariant(appearance(), id));
  }

  // Shows a highlighted theme in its own mode, so a dark theme is visible
  // even while the light one is showing.
  function previewVariant(mode: Mode, id: VariantId | null) {
    preview(
      id
        ? { ...chooseVariant(appearance(), id), scheme: mode }
        : draftAppearance(),
    );
  }

  function endPreview() {
    preview(draftAppearance());
  }

  return {
    settings,
    appearance,
    editor,
    error,
    selectScheme,
    selectVariant,
    previewVariant,
    endPreview,
  };
}

export type AppearanceControls = ReturnType<typeof useAppearanceControls>;

export function ColorSchemeControl(props: { controls: AppearanceControls }) {
  return (
    <SegmentedControl
      class={styles.schemes}
      aria-label="Color scheme"
      value={props.controls.appearance().scheme}
      onValueChange={(next) => {
        if (next === "system" || next === "light" || next === "dark") {
          props.controls.selectScheme(next);
        }
      }}
    >
      <For each={schemes}>
        {(scheme) => (
          <SegmentedControlItem value={scheme.value} title={scheme.label}>
            <span
              class={styles.sample}
              data-mode={scheme.value}
              aria-hidden="true"
            >
              <span />
            </span>
            <span class="sr-only">{scheme.label}</span>
          </SegmentedControlItem>
        )}
      </For>
    </SegmentedControl>
  );
}

export function ThemeControl(props: {
  controls: AppearanceControls;
  mode: Mode;
}) {
  const current = () => {
    const id = props.controls.appearance()[props.mode];
    return isVariantId(id) ? id : null;
  };
  return (
    <ThemeSelect
      mode={props.mode}
      label={props.mode === "light" ? "Light theme" : "Dark theme"}
      value={current()}
      onValueChange={props.controls.selectVariant}
      onHighlight={(id) => props.controls.previewVariant(props.mode, id)}
      onOpenChange={(open) => {
        if (!open) props.controls.endPreview();
      }}
    />
  );
}

export function AppearancePreviews(props: { controls: AppearanceControls }) {
  const controls = props.controls;
  return (
    <div class="@container">
      <div class="grid min-w-0 grid-cols-1 gap-5 @xl:grid-cols-2">
        <For each={["light", "dark"] as const}>
          {(mode) => (
            <EditorPreview
              theme={resolveVariant(slotSource(controls.appearance(), mode))}
              fontSize={controls.editor().fontSize}
              wrapLines={controls.editor().wrapLines}
            />
          )}
        </For>
      </div>
    </div>
  );
}
