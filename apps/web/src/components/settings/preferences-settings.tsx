import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { OptionSelect, optionsOf } from "#components/option-select.tsx";
import { Button } from "#components/ui/button.tsx";
import { Field, FieldDescription, FieldLabel } from "#components/ui/field.tsx";
import { Icon } from "#components/ui/icon.tsx";
import { Input } from "#components/ui/input.tsx";
import { Switch } from "#components/ui/switch.tsx";
import { editorKeymapLabels } from "#lib/editor/keymaps/keymaps.ts";
import {
  spellingLanguageLabels,
  spellingLanguages,
} from "#lib/editor/spelling/languages.ts";
import { requestErrorMessage } from "#lib/request-error.ts";
import { changeDictionary } from "#lib/settings/settings.functions.ts";
import {
  autoCompileDelays,
  editorFontSizes,
  editorLintDelays,
  type Settings,
  type SettingsPatch,
} from "#lib/settings/settings.schema.ts";
import {
  showSettings,
  useSettings,
  useSettingsChange,
} from "#lib/settings/viewer.functions.ts";

import { preferenceSections } from "./preference-sections.ts";
import {
  PreferenceRow,
  PreferenceRows,
  PreferencesPage,
} from "./settings-ui.tsx";

const sectionRows = {
  editor: EditorRows,
  compile: CompileRows,
  spelling: SpellingRows,
};

type RowsProps = { settings: Settings; save: (patch: SettingsPatch) => void };

export function PreferencesSettings({
  section,
}: {
  section: keyof typeof preferenceSections;
}) {
  const { title } = preferenceSections[section];
  const Rows = sectionRows[section];
  const settings = useSettings();
  const change = useSettingsChange();
  return (
    <PreferencesPage
      title={title}
      error={
        change.isError && "Could not save your settings. Check your connection."
      }
    >
      <PreferenceRows>
        <Rows settings={settings} save={change.mutate} />
      </PreferenceRows>
    </PreferencesPage>
  );
}

const keymapOptions = optionsOf(editorKeymapLabels);
const languageOptions = spellingLanguages.map((value) => ({
  value,
  label: value === "off" ? "Off" : spellingLanguageLabels[value],
}));

function EditorRows({ settings: { editor }, save }: RowsProps) {
  return (
    <>
      <PreferenceRow label="Font size">
        <Input
          type="number"
          min={editorFontSizes.min}
          max={editorFontSizes.max}
          step="1"
          aria-label="Font size"
          defaultValue={String(editor.fontSize)}
          onChange={({ currentTarget: input }) => {
            const fontSize = input.valueAsNumber;
            if (fontSize !== editor.fontSize && input.checkValidity())
              save({ editor: { fontSize } });
          }}
          required
          className="w-24 tabular-nums"
        />
      </PreferenceRow>
      <PreferenceRow label="Keymap">
        <PreferenceSelect
          label="Keymap"
          options={keymapOptions}
          value={editor.keymap}
          onChange={(keymap) => save({ editor: { keymap } })}
        />
      </PreferenceRow>
      <PreferenceRow label="Wrap long lines">
        <Switch
          checked={editor.wrapLines}
          aria-label="Wrap long lines"
          onCheckedChange={(wrapLines) => save({ editor: { wrapLines } })}
        />
      </PreferenceRow>
      <PreferenceRow label="Inline equation preview">
        <Switch
          checked={editor.equationPreview}
          aria-label="Inline equation preview"
          onCheckedChange={(equationPreview) =>
            save({ editor: { equationPreview } })
          }
        />
      </PreferenceRow>
      <PreferenceRow label="Lint delay">
        <DelaySelect
          label="Lint delay"
          delays={editorLintDelays}
          format={(delay) => (delay ? `${delay} ms` : "Immediately")}
          value={editor.lintDelay}
          onChange={(lintDelay) => save({ editor: { lintDelay } })}
        />
      </PreferenceRow>
    </>
  );
}

function CompileRows({ settings: { compile }, save }: RowsProps) {
  return (
    <>
      <PreferenceRow label="Compile on save">
        <Switch
          checked={compile.onSave}
          aria-label="Compile on save"
          onCheckedChange={(onSave) => save({ compile: { onSave } })}
        />
      </PreferenceRow>
      <PreferenceRow
        label="Fast PDF preview"
        description="References and citations follow in a second pass."
      >
        <Switch
          checked={compile.fastPreview}
          aria-label="Fast PDF preview"
          onCheckedChange={(fastPreview) => save({ compile: { fastPreview } })}
        />
      </PreferenceRow>
      <PreferenceRow label="Compile after inactivity">
        <DelaySelect
          label="Compile after inactivity"
          delays={autoCompileDelays}
          format={(delay) => (delay ? `${delay} s` : "Off")}
          value={compile.afterIdle}
          onChange={(afterIdle) => save({ compile: { afterIdle } })}
        />
      </PreferenceRow>
    </>
  );
}

function SpellingRows({ settings: { spelling }, save }: RowsProps) {
  return (
    <>
      <PreferenceRow
        label="Language"
        description="For projects that don't set one."
      >
        <PreferenceSelect
          label="Language"
          options={languageOptions}
          value={spelling.language}
          onChange={(language) => save({ spelling: { language } })}
        />
      </PreferenceRow>
      <PreferenceRow
        label="Check grammar"
        description="For projects that don't set it."
      >
        <Switch
          checked={spelling.grammar}
          aria-label="Check grammar"
          onCheckedChange={(grammar) => save({ spelling: { grammar } })}
        />
      </PreferenceRow>
      <PersonalDictionary words={spelling.words} />
    </>
  );
}

function PersonalDictionary({ words }: { words: readonly string[] }) {
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (data: { word: string; known: boolean }) =>
      changeDictionary({ data }),
    onSuccess: (settings) => showSettings(queryClient, settings),
  });

  return (
    <div className="grid gap-y-3 py-3.5">
      <Field className="grid gap-y-1">
        <FieldLabel className="font-medium">Personal dictionary</FieldLabel>
        <FieldDescription className="text-muted-foreground">
          A lowercase word also covers its capitalized form.
        </FieldDescription>
        <form
          className="mt-2 flex max-w-sm gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const word = String(new FormData(form).get("word")).trim();
            if (word)
              change.mutate(
                { word, known: true },
                { onSuccess: () => form.reset() },
              );
          }}
        >
          <Input
            name="word"
            className="flex-1"
            placeholder="Add a word"
            autoComplete="off"
          />
          <Button type="submit" variant="outline">
            Add
          </Button>
        </form>
      </Field>
      {words.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Dictionary words">
          {words.map((word) => (
            <li
              key={word}
              className="border-border flex items-center gap-1 rounded-md border py-0.5 ps-2 pe-1"
            >
              {word}
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={`Remove ${word}`}
                onClick={() => change.mutate({ word, known: false })}
              >
                <Icon icon={Cancel01Icon} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {change.isError && (
        <p role="alert" className="text-destructive">
          {requestErrorMessage(
            change.error,
            "Could not change your dictionary",
          )}
        </p>
      )}
    </div>
  );
}

function PreferenceSelect<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <OptionSelect
      aria-label={label}
      className="w-48 max-w-full justify-between"
      options={options}
      value={value}
      onValueChange={onChange}
    />
  );
}

function DelaySelect<Delay extends number>({
  label,
  delays,
  format,
  value,
  onChange,
}: {
  label: string;
  delays: readonly Delay[];
  format: (delay: Delay) => string;
  value: Delay;
  onChange: (delay: Delay) => void;
}) {
  return (
    <PreferenceSelect
      label={label}
      options={delays.map((delay) => ({
        value: String(delay),
        label: format(delay),
      }))}
      value={String(value)}
      onChange={(next) => {
        const delay = delays.find((delay) => String(delay) === next);
        if (delay !== undefined) onChange(delay);
      }}
    />
  );
}
