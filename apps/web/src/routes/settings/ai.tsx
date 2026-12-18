import { revalidate } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { createMemo, createSignal, Show } from "solid-js";

import {
  SettingsFrame,
  SettingsGroup,
} from "~/components/settings/settings-frame";
import { Button } from "~/components/ui/button";
import { SelectField } from "~/components/ui/select-field";
import { changeAiModel, loadAiSettings } from "~/data/settings/ai";

import styles from "~/components/settings/settings.module.css";

export default function AiSettings() {
  const settings = createMemo(() => loadAiSettings());
  const defaultValue = "agent-default";
  const models = createMemo(() => {
    const data = settings();
    const options = [
      { value: defaultValue, label: "Use the agent default" },
      ...data.models.map(({ id, name }) => ({ value: id, label: name })),
    ];
    if (
      data.defaultModel &&
      !data.models.some(({ id }) => id === data.defaultModel)
    )
      options.push({
        value: data.defaultModel,
        label: `${data.defaultModel} (unavailable)`,
      });
    return options;
  });
  const [pending, setPending] = createSignal(false);
  const [status, setStatus] = createSignal("");
  const [error, setError] = createSignal("");
  useHead({ tag: "title", props: { children: "AI settings | Texfolia" } });

  async function save(form: HTMLFormElement) {
    if (pending()) return;
    const value = String(new FormData(form).get("model") ?? defaultValue);
    const model = value === defaultValue ? null : value;
    setPending(true);
    setStatus("");
    setError("");
    try {
      await changeAiModel(model);
      revalidate(loadAiSettings.keyFor());
      setStatus("Preferred model saved.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save the model.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <SettingsFrame title="AI">
      <form
        class={styles.stack}
        onSubmit={(event) => {
          event.preventDefault();
          void save(event.currentTarget);
        }}
      >
        <SettingsGroup title="Agent">
          <SelectField
            class={styles.item}
            name="model"
            label="Default AI model"
            description="Used for new conversations. AI requires Pro or Team."
            initial={settings().defaultModel ?? defaultValue}
            choices={models()}
            disabled={pending() || Boolean(settings().modelsError)}
          />
        </SettingsGroup>
        <Show when={error() || settings().modelsError}>
          <p role="alert">{error() || settings().modelsError}</p>
        </Show>
        <div class={styles.actions}>
          <p role="status">{status()}</p>
          <Button
            type="submit"
            disabled={pending() || Boolean(settings().modelsError)}
          >
            Save model
          </Button>
        </div>
      </form>
    </SettingsFrame>
  );
}
