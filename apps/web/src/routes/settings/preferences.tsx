import { Check } from "@lucide/solid";
import { useHead } from "@solidjs/web";
import { Button } from "@ui-sdk/solid/button";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { createMemo, createSignal, For, onSettled, Show } from "solid-js";

import { SettingsFrame } from "#/components/settings/frame";
import {
  editorKeymapLabels,
  editorKeymaps,
} from "#/lib/editor/keymaps/keymaps";
import { isThemeId, themeCatalog } from "#/lib/editor/themes/themes";
import {
  holdAccountSettings,
  type AccountSettings,
} from "#/lib/settings/account-settings.browser";
import { loadSettingsUser } from "#/lib/settings/session";
import {
  autoCompileDelays,
  editorFontSizes,
  editorLintDelays,
} from "#/lib/settings/settings-documents";
import type { AccountSettingsStore } from "#/lib/settings/settings.functions";
import { defaultSettings, type Settings } from "#/lib/settings/settings.schema";

const keymapOptions = editorKeymaps.map((value) => ({
  value,
  label: editorKeymapLabels[value],
}));
const themeOptions = [
  { value: "system", label: "System" },
  ...themeCatalog.map((theme) => ({ value: theme.id, label: theme.name })),
];
const lintOptions = editorLintDelays.map((value) => ({
  value: String(value),
  label: value === 0 ? "Immediately" : `${value} ms`,
}));
const idleOptions = autoCompileDelays.map((value) => ({
  value: String(value),
  label: value === 0 ? "Off" : `${value} s`,
}));

function PreferenceSelect(props: {
  name: string;
  label: string;
  current: string;
  options: { value: string; label: string }[];
}) {
  return (
    <Select
      name={props.name}
      defaultValue={props.current}
      items={props.options}
    >
      <SelectLabel>{props.label}</SelectLabel>
      <SelectTrigger class="secondary">
        <SelectValue />
      </SelectTrigger>
      <SelectContent class="border-border z-50 rounded border bg-white p-2 shadow">
        <For each={props.options}>
          {(entry) => (
            <SelectItem
              class="data-highlighted:bg-muted cursor-default px-2 py-1"
              value={entry.value}
            >
              {entry.label}
            </SelectItem>
          )}
        </For>
      </SelectContent>
    </Select>
  );
}

function PreferencesForm(props: { userId: string }) {
  const [settings, setSettings] = createSignal<Settings>(defaultSettings);
  const [ready, setReady] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [status, setStatus] = createSignal("");
  let store: AccountSettingsStore | undefined;
  let account: AccountSettings | undefined;

  onSettled(() => {
    const hold = holdAccountSettings(props.userId);
    account = hold.account;
    store = account.store;
    const sync = () => {
      if (!store) return;
      setSettings(store.get());
      setReady(store.isLoaded());
    };
    const unsubscribe = store.subscribe(sync);
    sync();
    return () => {
      unsubscribe();
      hold.release();
    };
  });

  async function save(form: FormData) {
    if (!store || !account || !ready() || saving()) return;
    setSaving(true);
    setStatus("");
    try {
      const current = store.get();
      const rawTheme = form.get("theme");
      const selection =
        rawTheme === "system"
          ? ({ kind: "system" } as const)
          : isThemeId(rawTheme)
            ? ({ kind: "theme", id: rawTheme } as const)
            : current.appearance.selection;
      await store.save({
        ...current,
        appearance: {
          ...current.appearance,
          selection,
        },
        editor: {
          ...current.editor,
          fontSize: Number(form.get("fontSize")),
          wrapLines: form.has("wrapLines"),
          equationPreview: form.has("equationPreview"),
          keymap:
            editorKeymaps.find((key) => key === form.get("keymap")) ??
            current.editor.keymap,
          lintDelay:
            editorLintDelays.find(
              (value) => String(value) === form.get("lintDelay"),
            ) ?? current.editor.lintDelay,
        },
        compile: {
          ...current.compile,
          onSave: form.has("onSave"),
          fastPreview: form.has("fastPreview"),
          afterIdle:
            autoCompileDelays.find(
              (value) => String(value) === form.get("afterIdle"),
            ) ?? current.compile.afterIdle,
        },
      });
      const documents = await account.documents();
      await documents.settings.save();
      setStatus("Preferences saved.");
    } catch {
      setStatus(
        "Could not save preferences. Check your connection and try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <h1 class="text-3xl font-semibold">Preferences</h1>
      <Show
        when={ready()}
        fallback={
          <p class="mt-4" role="status">
            Loading preferences…
          </p>
        }
      >
        <form
          class="mt-5 grid max-w-sm gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            void save(new FormData(event.currentTarget));
          }}
        >
          <Field class="grid gap-2">
            <FieldLabel>Source editor font size</FieldLabel>
            <Input
              name="fontSize"
              class="input"
              type="number"
              min={editorFontSizes.min}
              max={editorFontSizes.max}
              defaultValue={String(settings().editor.fontSize)}
              required
            />
          </Field>
          <div class="grid gap-2">
            <PreferenceSelect
              name="theme"
              label="Editor theme"
              current={(() => {
                const selection = settings().appearance.selection;
                return selection.kind === "system" ? "system" : selection.id;
              })()}
              options={themeOptions}
            />
          </div>
          <div class="grid gap-2">
            <PreferenceSelect
              name="keymap"
              label="Editor keymap"
              current={settings().editor.keymap}
              options={keymapOptions}
            />
          </div>
          <div class="grid gap-2">
            <PreferenceSelect
              name="lintDelay"
              label="Lint delay"
              current={String(settings().editor.lintDelay)}
              options={lintOptions}
            />
          </div>
          <Field class="flex items-center gap-3">
            <Checkbox
              name="onSave"
              class="border-control-strong grid size-6 place-items-center rounded border"
              defaultChecked={settings().compile.onSave}
            >
              <CheckboxIndicator aria-hidden="true">
                <Check size={14} strokeWidth={1} />
              </CheckboxIndicator>
            </Checkbox>
            <FieldLabel>Compile on save</FieldLabel>
          </Field>
          <Field class="flex items-center gap-3">
            <Checkbox
              name="fastPreview"
              class="border-control-strong grid size-6 place-items-center rounded border"
              defaultChecked={settings().compile.fastPreview}
            >
              <CheckboxIndicator aria-hidden="true">
                <Check size={14} strokeWidth={1} />
              </CheckboxIndicator>
            </Checkbox>
            <FieldLabel>Fast PDF preview</FieldLabel>
          </Field>
          <div class="grid gap-2">
            <PreferenceSelect
              name="afterIdle"
              label="Compile after inactivity"
              current={String(settings().compile.afterIdle)}
              options={idleOptions}
            />
          </div>
          <Field class="flex items-center gap-3">
            <Checkbox
              name="wrapLines"
              class="border-control-strong grid size-6 place-items-center rounded border"
              defaultChecked={settings().editor.wrapLines}
            >
              <CheckboxIndicator aria-hidden="true">
                <Check size={14} strokeWidth={1} />
              </CheckboxIndicator>
            </Checkbox>
            <FieldLabel>Wrap long lines</FieldLabel>
          </Field>
          <Field class="flex items-center gap-3">
            <Checkbox
              name="equationPreview"
              class="border-control-strong grid size-6 place-items-center rounded border"
              defaultChecked={settings().editor.equationPreview}
            >
              <CheckboxIndicator aria-hidden="true">
                <Check size={14} strokeWidth={1} />
              </CheckboxIndicator>
            </Checkbox>
            <FieldLabel>Inline equation preview</FieldLabel>
          </Field>
          <Button class="primary" type="submit" disabled={saving()}>
            Save preferences
          </Button>
          <p class="text-sm" role="status">
            {status()}
          </p>
        </form>
      </Show>
    </>
  );
}

export default function Preferences() {
  useHead({ tag: "title", props: { children: "Preferences | Texfolia" } });
  const account = createMemo(() => loadSettingsUser("/settings/preferences"));
  return (
    <SettingsFrame page="preferences">
      <Show when={account()?.id} keyed>
        {(id) => <PreferencesForm userId={id} />}
      </Show>
    </SettingsFrame>
  );
}
