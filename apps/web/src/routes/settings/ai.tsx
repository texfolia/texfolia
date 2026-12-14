import { revalidate } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { createMemo, createSignal, For, Show } from "solid-js";

import { Button } from "#/components/ui/button";
import { changeAiModel, loadAiSettings } from "#/features/settings/ai";
import { SettingsFrame } from "#/features/settings/settings-frame";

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
    <SettingsFrame>
      <h1 class="mb-2 text-2xl font-semibold">AI</h1>
      <p class="mb-4 text-sm">
        Choose the default model for new agent conversations. AI requires Pro or
        Team.
      </p>
      <form
        class="grid max-w-md gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save(event.currentTarget);
        }}
      >
        <Select
          name="model"
          defaultValue={settings().defaultModel ?? defaultValue}
          items={models()}
          disabled={pending() || Boolean(settings().modelsError)}
        >
          <SelectLabel>Default AI model</SelectLabel>
          <SelectTrigger class="secondary">
            <SelectValue />
          </SelectTrigger>
          <SelectContent class="border-border bg-background text-foreground z-50 max-h-64 overflow-auto rounded border p-2 shadow">
            <For each={models()}>
              {(model) => (
                <SelectItem
                  class="data-highlighted:bg-muted cursor-default px-2 py-1"
                  value={model.value}
                >
                  {model.label}
                </SelectItem>
              )}
            </For>
          </SelectContent>
        </Select>
        <Show when={error() || settings().modelsError}>
          <p role="alert">{error() || settings().modelsError}</p>
        </Show>
        <p role="status">{status()}</p>
        <Button
          variant="outline"
          class="primary justify-self-start"
          type="submit"
          disabled={pending() || Boolean(settings().modelsError)}
        >
          Save model
        </Button>
      </form>
    </SettingsFrame>
  );
}
