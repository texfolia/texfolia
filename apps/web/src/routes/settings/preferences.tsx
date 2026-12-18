import { useHead } from "@solidjs/web";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { createMemo, createSignal, Show } from "solid-js";

import {
  SettingsFrame,
  SettingsGroup,
  SettingsItem,
} from "~/components/settings/settings-frame";
import { Button } from "~/components/ui/button";
import { SelectField } from "~/components/ui/select-field";
import { loadSettingsUser } from "~/data/settings/session";
import {
  editorKeymapLabels,
  editorKeymaps,
} from "~/lib/editor/keymaps/keymaps";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";
import {
  autoCompileDelays,
  editorLintDelays,
} from "~/lib/settings/settings.schema";
import { useTheme } from "~/providers/theme-provider";

import styles from "~/components/settings/settings.module.css";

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
        <SelectField
          class={styles.item}
          name="keymap"
          label="Editor keymap"
          initial={settings().editor.keymap}
          choices={keymapOptions}
        />
        <SelectField
          class={styles.item}
          name="lintDelay"
          label="Lint delay"
          description="How long to wait after typing before checking for problems."
          initial={String(settings().editor.lintDelay)}
          choices={lintOptions}
        />
      </SettingsGroup>
      <SettingsGroup title="Compilation">
        <SettingsItem label="Compile on save">
          <Switch name="onSave" defaultChecked={settings().compile.onSave}>
            <SwitchThumb />
          </Switch>
        </SettingsItem>
        <SelectField
          class={styles.item}
          name="afterIdle"
          label="Compile after inactivity"
          initial={String(settings().compile.afterIdle)}
          choices={idleOptions}
        />
        <SettingsItem
          label="Fast PDF preview"
          description="Show the first PDF while references finish compiling."
        >
          <Switch
            name="fastPreview"
            defaultChecked={settings().compile.fastPreview}
          >
            <SwitchThumb />
          </Switch>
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
        {(account) => <PreferencesForm store={account} />}
      </Show>
    </SettingsFrame>
  );
}
