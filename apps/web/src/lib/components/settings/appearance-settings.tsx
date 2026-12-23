import {
  SegmentedControl,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { useEffect } from "react";

import { EditorPreview } from "#lib/components/settings/editor-preview.tsx";
import {
  PreferenceRow,
  PreferenceRows,
  PreferencesPage,
} from "#lib/components/settings/settings-ui.tsx";
import { ThemeSelect } from "#lib/components/settings/theme-select.tsx";
import {
  type Appearance,
  chooseVariant,
} from "#lib/editor/themes/appearance.ts";
import { isVariantId, type VariantId } from "#lib/editor/themes/catalog.ts";
import type { Mode } from "#lib/editor/themes/roles.ts";
import { useTheme } from "#lib/editor/themes/theme-context.tsx";
import {
  useSettings,
  useSettingsChange,
} from "#lib/settings/viewer.functions.ts";

import styles from "#lib/components/settings/appearance-page.module.css";

const schemes = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

const themeRows = [
  {
    mode: "light",
    label: "Light theme",
    description: "Colors used when the color scheme is light.",
  },
  {
    mode: "dark",
    label: "Dark theme",
    description: "Colors used when the color scheme is dark.",
  },
] as const;

export function AppearanceSettings() {
  const { appearance: saved, editor } = useSettings();
  const { light, dark, preview } = useTheme();
  const change = useSettingsChange();
  // What is being saved shows at once, until the server answers.
  const appearance = (change.isPending && change.variables.appearance) || saved;

  useEffect(() => () => preview(undefined), [preview]);

  function save(next: Appearance) {
    preview(next);
    change.mutate(
      { appearance: next },
      { onSettled: () => preview(undefined) },
    );
  }

  function previewVariant(mode: Mode, id: VariantId | null) {
    preview(
      id ? { ...chooseVariant(appearance, id), scheme: mode } : appearance,
    );
  }

  return (
    <PreferencesPage
      title="Appearance"
      description="Choose the colors you see in the app and editor."
      error={change.isError && "Could not save appearance settings. Try again."}
    >
      <h2 className="mb-3 text-sm font-medium">Visual style</h2>
      <PreferenceRows>
        <PreferenceRow
          label="Color scheme"
          description="Follow your system, or always use the light or dark theme."
        >
          <SegmentedControl
            className={styles.schemes}
            aria-label="Color scheme"
            value={appearance.scheme}
            onValueChange={(next) => {
              const scheme = schemes.find(({ value }) => value === next);
              if (scheme) save({ ...appearance, scheme: scheme.value });
            }}
          >
            {schemes.map(({ value, label }) => (
              <SegmentedControlItem key={value} value={value} title={label}>
                <span
                  className={styles.sample}
                  data-mode={value}
                  aria-hidden="true"
                >
                  <span />
                </span>
                <span className="sr-only">{label}</span>
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </PreferenceRow>
        {themeRows.map(({ mode, label, description }) => {
          const chosen = appearance[mode];
          return (
            <PreferenceRow key={mode} label={label} description={description}>
              <ThemeSelect
                mode={mode}
                label={label}
                value={isVariantId(chosen) ? chosen : null}
                onValueChange={(id) => save(chooseVariant(appearance, id))}
                onHighlight={(id) => previewVariant(mode, id)}
                onClose={() => preview(appearance)}
              />
            </PreferenceRow>
          );
        })}
      </PreferenceRows>
      <div className="@container mt-6">
        <div className="grid min-w-0 grid-cols-1 gap-5 @xl:grid-cols-2">
          {[light, dark].map((theme) => (
            <EditorPreview
              key={theme.mode}
              theme={theme}
              fontSize={editor.fontSize}
              wrapLines={editor.wrapLines}
            />
          ))}
        </div>
      </div>
    </PreferencesPage>
  );
}
