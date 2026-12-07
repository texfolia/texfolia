import { Checkbox } from "@texfolia/ui/components/checkbox";
import { Input } from "@texfolia/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@texfolia/ui/components/native-select";
import { lazy, Suspense, useId, useState } from "react";

import {
  editorKeymapLabels,
  editorKeymaps,
} from "#/lib/editor/keymaps/keymaps";
import { useSettings } from "#/lib/settings/settings-provider";
import { draftOf } from "#/lib/settings/settings-store";
import {
  autoCompileDelays,
  defaultSettings,
  editorLintDelays,
  type Settings,
} from "#/lib/settings/settings.schema";

import { AppearanceSettings } from "./appearance-settings";
import { PersonalDictionary } from "./personal-dictionary";
import { SettingRow } from "./setting-row";
import type { SettingEntry } from "./settings-catalog";
import { ShortcutSettings } from "./shortcut-settings";

// The JSON editors bring CodeMirror and Yjs, which the other rows don't need.
const LazySettingsJson = lazy(async () => ({
  default: (await import("./settings-json")).SettingsJson,
}));

function SettingsJson() {
  return (
    <Suspense
      fallback={
        <p role="status" className="text-muted-foreground text-sm">
          Loading the JSON editors…
        </p>
      }
    >
      <LazySettingsJson />
    </Suspense>
  );
}

type Group = "editor" | "compile";

/** A preference in the draft, its default, and how to change it. */
function usePreference<G extends Group, K extends keyof Settings[G]>(
  group: G,
  key: K,
) {
  const { value, setDraft, current } = useSettings((state) => ({
    current: draftOf(state)[group],
    value: draftOf(state)[group][key],
    setDraft: state.setDraft,
  }));
  const fallback = defaultSettings[group][key];
  const set = (next: Settings[G][K]) =>
    setDraft(group, { ...current, [key]: next });
  return {
    value,
    set,
    modified: value !== fallback,
    reset: () => set(fallback),
  };
}

type BooleanKey<G extends Group> = {
  [K in keyof Settings[G]]: Settings[G][K] extends boolean ? K : never;
}[keyof Settings[G]] &
  string;

function CheckboxRow<G extends Group>({
  group,
  settingKey,
  category,
  title,
  label,
  description,
}: {
  group: G;
  settingKey: BooleanKey<G>;
  category: string;
  title: string;
  label: string;
  description?: string;
}) {
  const preference = usePreference(group, settingKey);
  const id = useId();
  return (
    <SettingRow
      category={category}
      title={title}
      settingKey={`${group}.${settingKey}`}
      description={description}
      modified={preference.modified}
      onReset={preference.reset}
    >
      <div className="flex items-center gap-2">
        <Checkbox
          id={id}
          checked={preference.value === true}
          onCheckedChange={(checked) =>
            preference.set((checked === true) as Settings[G][BooleanKey<G>])
          }
        />
        <label htmlFor={id} className="text-sm">
          {label}
        </label>
      </div>
    </SettingRow>
  );
}

const fontSizes = { min: 10, max: 24 };

function FontSizeRow() {
  const preference = usePreference("editor", "fontSize");
  const id = useId();
  // What is being typed, which may not be a size yet.
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <SettingRow
      id={id}
      category="Editor"
      title="Font size"
      settingKey="editor.fontSize"
      description={`The editor's font size in pixels, from ${fontSizes.min} to ${fontSizes.max}.`}
      modified={preference.modified}
      onReset={preference.reset}
    >
      <Input
        id={id}
        type="number"
        className="w-32"
        min={fontSizes.min}
        max={fontSizes.max}
        value={typed ?? preference.value}
        onBlur={() => setTyped(null)}
        onChange={(event) => {
          setTyped(event.target.value);
          const fontSize = event.target.valueAsNumber;
          if (
            Number.isInteger(fontSize) &&
            fontSize >= fontSizes.min &&
            fontSize <= fontSizes.max
          )
            preference.set(fontSize);
        }}
      />
    </SettingRow>
  );
}

function KeymapRow() {
  const preference = usePreference("editor", "keymap");
  const id = useId();
  return (
    <SettingRow
      id={id}
      category="Editor"
      title="Keymap"
      settingKey="editor.keymap"
      description="Vim and Emacs keep the Ctrl and Alt keys they use while the editor has focus. Save, Save & compile, Clean build, and tab switching keep their shortcuts everywhere."
      modified={preference.modified}
      onReset={preference.reset}
    >
      <NativeSelect
        id={id}
        className="w-full"
        value={preference.value}
        onChange={(event) => {
          const keymap = editorKeymaps.find(
            (keymap) => keymap === event.target.value,
          );
          if (keymap) preference.set(keymap);
        }}
      >
        {editorKeymaps.map((keymap) => (
          <NativeSelectOption key={keymap} value={keymap}>
            {editorKeymapLabels[keymap]}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </SettingRow>
  );
}

function LintDelayRow() {
  const preference = usePreference("editor", "lintDelay");
  const id = useId();
  return (
    <SettingRow
      id={id}
      category="Editor"
      title="Lint delay"
      settingKey="editor.lintDelay"
      description="How long to wait after typing before updating LaTeX lint diagnostics. None lints on every keystroke."
      modified={preference.modified}
      onReset={preference.reset}
    >
      <NativeSelect
        id={id}
        className="w-full"
        value={String(preference.value)}
        onChange={(event) => {
          const lintDelay = editorLintDelays.find(
            (ms) => String(ms) === event.target.value,
          );
          if (lintDelay !== undefined) preference.set(lintDelay);
        }}
      >
        {editorLintDelays.map((ms) => (
          <NativeSelectOption key={ms} value={ms}>
            {ms ? `${ms} ms` : "None (every keystroke)"}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </SettingRow>
  );
}

function AfterIdleRow() {
  const preference = usePreference("compile", "afterIdle");
  const id = useId();
  return (
    <SettingRow
      id={id}
      category="Editor"
      title="Compile after editing stops"
      settingKey="compile.afterIdle"
      description="Saves and compiles once you stop typing. Builds count toward your plan's usage limits, and pause if a limit is reached until you compile manually."
      modified={preference.modified}
      onReset={preference.reset}
    >
      <NativeSelect
        id={id}
        className="w-full"
        value={String(preference.value)}
        onChange={(event) => {
          const afterIdle = autoCompileDelays.find(
            (seconds) => String(seconds) === event.target.value,
          );
          if (afterIdle !== undefined) preference.set(afterIdle);
        }}
      >
        {autoCompileDelays.map((seconds) => (
          <NativeSelectOption key={seconds} value={seconds}>
            {seconds ? `After ${seconds}s idle` : "Off"}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </SettingRow>
  );
}

/** Your preferences, saved to your account, in the order Settings lists them. */
export const userEntries: SettingEntry[] = [
  {
    id: "appearance",
    section: "Appearance",
    title: "Workspace theme",
    settingKey: "appearance.theme",
    keywords: "dark light color colour pdf mode",
    description: "The theme, and whether PDFs match it.",
    Row: AppearanceSettings,
  },
  {
    id: "editor.fontSize",
    section: "Editor",
    title: "Font size",
    settingKey: "editor.fontSize",
    keywords: "text zoom",
    description: "The editor's font size in pixels.",
    Row: FontSizeRow,
  },
  {
    id: "editor.wrapLines",
    section: "Editor",
    title: "Wrap lines",
    settingKey: "editor.wrapLines",
    keywords: "soft wrap word wrap",
    description:
      "Wrap long lines in the editor. The editor toolbar's Wrap lines control saves immediately.",
    Row: () => (
      <CheckboxRow
        group="editor"
        settingKey="wrapLines"
        category="Editor"
        title="Wrap lines"
        label="Wrap lines in the editor"
        description="The editor toolbar's Wrap lines control saves immediately."
      />
    ),
  },
  {
    id: "editor.equationPreview",
    section: "Editor",
    title: "Equation preview",
    settingKey: "editor.equationPreview",
    keywords: "math formula hover render",
    description:
      "Shows a rendered preview when hovering over or editing a LaTeX math formula.",
    Row: () => (
      <CheckboxRow
        group="editor"
        settingKey="equationPreview"
        category="Editor"
        title="Equation preview"
        label="Preview equations in the editor"
        description="Shows a rendered preview when hovering over or editing a LaTeX math formula."
      />
    ),
  },
  {
    id: "editor.keymap",
    section: "Editor",
    title: "Keymap",
    settingKey: "editor.keymap",
    keywords: "vim emacs keybindings",
    description: "Default, Vim, or Emacs key bindings in the editor.",
    Row: KeymapRow,
  },
  {
    id: "editor.lintDelay",
    section: "Editor",
    title: "Lint delay",
    settingKey: "editor.lintDelay",
    keywords: "diagnostics problems debounce",
    description:
      "How long to wait after typing before updating LaTeX lint diagnostics.",
    Row: LintDelayRow,
  },
  {
    id: "compile.onSave",
    section: "Editor",
    title: "Compile after saving",
    settingKey: "compile.onSave",
    keywords: "save build auto",
    description:
      "Save reuses the build cache. Save without compiling and Clean build stay available in the File menu and as shortcuts.",
    Row: () => (
      <CheckboxRow
        group="compile"
        settingKey="onSave"
        category="Editor"
        title="Compile after saving"
        label="Compile after saving"
        description="Save reuses the build cache. Save without compiling and Clean build stay available in the File menu and as shortcuts."
      />
    ),
  },
  {
    id: "compile.fastPreview",
    section: "Editor",
    title: "Fast single-pass preview",
    settingKey: "compile.fastPreview",
    keywords: "fast preview single pass biber bibtex references convergence",
    description:
      "Stream a single-pass preview PDF immediately using cached auxiliary files, then finalize cross-references and bibliographies in the background when needed.",
    Row: () => (
      <CheckboxRow
        group="compile"
        settingKey="fastPreview"
        category="Editor"
        title="Fast single-pass preview"
        label="Fast single-pass preview"
        description="Stream a single-pass preview PDF immediately using cached auxiliary files, then finalize cross-references and bibliographies in the background when needed."
      />
    ),
  },
  {
    id: "compile.afterIdle",
    section: "Editor",
    title: "Compile after editing stops",
    settingKey: "compile.afterIdle",
    keywords: "auto compile idle build",
    description: "Saves and compiles once you stop typing.",
    Row: AfterIdleRow,
  },
  {
    id: "spelling.words",
    section: "Spelling",
    title: "Personal dictionary",
    settingKey: "spelling.words",
    keywords: "words spellcheck ignore",
    description: "Words never flagged in any project or language.",
    Row: PersonalDictionary,
  },
  {
    id: "shortcuts",
    section: "Keyboard shortcuts",
    title: "Keyboard shortcuts",
    settingKey: "keybindings.json",
    keywords: "hotkeys keybindings keys",
    description: "Change the keys for Texfolia's commands.",
    Row: ShortcutSettings,
  },
  {
    id: "json",
    section: "JSON",
    title: "settings.json and keybindings.json",
    keywords: "json file raw edit",
    description:
      "Your preferences as two files, like VS Code's. Edits there apply right away.",
    Row: SettingsJson,
  },
];
