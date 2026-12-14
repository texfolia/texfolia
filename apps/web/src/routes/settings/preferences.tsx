import { useHead } from "@solidjs/web";
import { createMemo, createSignal, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Switch } from "~/components/ui/switch";
import {
  editorKeymapLabels,
  editorKeymaps,
} from "~/features/editor/keymaps/keymaps";
import { useTheme } from "~/features/editor/themes/theme-provider";
import { loadSettingsUser } from "~/features/settings/session";
import {
  SettingsFrame,
  SettingsGroup,
  SettingsItem,
} from "~/features/settings/settings-frame";
import { SettingsSelect } from "~/features/settings/settings-select";
import type { AccountSettingsStore } from "~/features/settings/settings.functions";
import {
  autoCompileDelays,
  editorFontSizes,
  editorLintDelays,
} from "~/features/settings/settings.schema";
import { ThemeSetting } from "~/features/settings/theme-setting";

import styles from "~/styles/settings.module.css";

const keymapOptions = editorKeymaps.map((value) => ({
  value,
  label: editorKeymapLabels[value],
}));
const lintOptions = editorLintDelays.map((value) => ({
  value: String(value),
  label: value === 0 ? "Immediately" : `${value} ms`,
}));
const idleOptions = autoCompileDelays.map((value) => ({
  value: String(value),
  label: value === 0 ? "Off" : `${value} s`,
}));

function PreferencesForm(props: { store: AccountSettingsStore }) {
  const settings = () => props.store.get();
  const [saving, setSaving] = createSignal(false);
  const [status, setStatus] = createSignal("");
  async function save(form: FormData) {
    if (saving()) return;
    setSaving(true);
    setStatus("");
    try {
      const current = settings();
      await props.store.save({
        ...current,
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
    <form
      class={styles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        void save(new FormData(event.currentTarget));
      }}
    >
      <SettingsGroup title="Editor">
        <SettingsItem label="Source editor font size">
          <div class="relative w-24 shrink-0">
            <Input
              class="pe-9 tabular-nums"
              name="fontSize"
              type="number"
              min={editorFontSizes.min}
              max={editorFontSizes.max}
              defaultValue={String(settings().editor.fontSize)}
              required
            />
            <span
              class="text-muted-foreground pointer-events-none absolute inset-y-0 end-3 flex items-center text-xs"
              aria-hidden="true"
            >
              px
            </span>
          </div>
        </SettingsItem>
        <SettingsSelect
          name="keymap"
          label="Editor keymap"
          current={settings().editor.keymap}
          options={keymapOptions}
        />
        <SettingsSelect
          name="lintDelay"
          label="Lint delay"
          description="How long to wait after typing before checking for problems."
          current={String(settings().editor.lintDelay)}
          options={lintOptions}
        />
        <SettingsItem label="Wrap long lines">
          <Switch
            name="wrapLines"
            defaultChecked={settings().editor.wrapLines}
          />
        </SettingsItem>
        <SettingsItem
          label="Inline equation preview"
          description="Show rendered math next to the equation under your cursor."
        >
          <Switch
            name="equationPreview"
            defaultChecked={settings().editor.equationPreview}
          />
        </SettingsItem>
      </SettingsGroup>
      <SettingsGroup title="Compilation">
        <SettingsItem label="Compile on save">
          <Switch name="onSave" defaultChecked={settings().compile.onSave} />
        </SettingsItem>
        <SettingsSelect
          name="afterIdle"
          label="Compile after inactivity"
          current={String(settings().compile.afterIdle)}
          options={idleOptions}
        />
        <SettingsItem
          label="Fast PDF preview"
          description="Show the first PDF while references finish compiling."
        >
          <Switch
            name="fastPreview"
            defaultChecked={settings().compile.fastPreview}
          />
        </SettingsItem>
      </SettingsGroup>
      <div class={styles.actions}>
        <p role="status">{status()}</p>
        <Button type="submit" disabled={saving()}>
          Save preferences
        </Button>
      </div>
    </form>
  );
}

export default function Preferences() {
  useHead({ tag: "title", props: { children: "Preferences | Texfolia" } });
  const { store } = useTheme();
  const user = createMemo(() => loadSettingsUser("/settings/preferences"));
  return (
    <SettingsFrame title="Preferences">
      <Show
        when={user() && store()}
        keyed
        fallback={<p role="status">Loading preferences…</p>}
      >
        {(account) => (
          <>
            <SettingsGroup title="Appearance">
              <ThemeSetting />
            </SettingsGroup>
            <PreferencesForm store={account} />
          </>
        )}
      </Show>
    </SettingsFrame>
  );
}
