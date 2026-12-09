import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@texfolia/ui/components/button";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@texfolia/ui/components/item";
import {
  NativeSelect,
  NativeSelectOption,
} from "@texfolia/ui/components/native-select";
import { useState } from "react";

import {
  getAccountAiSettings,
  saveAccountAiSettings,
} from "#/lib/settings/account-settings.functions";

function AiSettingsPage() {
  const settings = Route.useLoaderData();
  const [model, setModel] = useState(settings.defaultModel ?? "");
  const [saved, setSaved] = useState(model);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-semibold">AI</h2>
        <p className="text-muted-foreground mt-2 text-sm">
          Choose the assistant’s default model for new conversations. AI
          requires Pro or Team.
        </p>
      </div>
      <Item variant="outline">
        <ItemContent className="gap-4">
          <ItemTitle>Preferred model</ItemTitle>
          <ItemDescription>
            Existing conversations keep their selected model.
          </ItemDescription>
          <label htmlFor="preferred-model" className="text-sm font-medium">
            Default AI model
          </label>
          <NativeSelect
            id="preferred-model"
            className="w-full"
            value={model}
            disabled={pending || !!settings.modelsError}
            onChange={(event) => setModel(event.target.value)}
          >
            <NativeSelectOption value="">
              Use the assistant default
            </NativeSelectOption>
            {settings.defaultModel &&
              !settings.models.some(
                (entry) => entry.id === settings.defaultModel,
              ) && (
                <NativeSelectOption value={settings.defaultModel}>
                  {settings.defaultModel} (unavailable)
                </NativeSelectOption>
              )}
            {settings.models.map((entry) => (
              <NativeSelectOption key={entry.id} value={entry.id}>
                {entry.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {settings.modelsError && (
            <p role="alert" className="text-destructive text-sm">
              {settings.modelsError}
            </p>
          )}
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <p role="status" className="text-muted-foreground text-sm">
            {message}
          </p>
          <Button
            className="w-fit"
            disabled={pending || model === saved || !!settings.modelsError}
            onClick={() => {
              setPending(true);
              setError("");
              void saveAccountAiSettings({
                data: { kind: "model", model: model || null },
              })
                .then(() => {
                  setSaved(model);
                  setMessage("Preferred model saved.");
                })
                .catch((cause: unknown) =>
                  setError(
                    cause instanceof Error
                      ? cause.message
                      : "Could not save model. Try again.",
                  ),
                )
                .finally(() => setPending(false));
            }}
          >
            {pending ? "Saving…" : "Save model"}
          </Button>
        </ItemContent>
      </Item>
    </div>
  );
}

export const Route = createFileRoute("/settings/ai")({
  loader: () => getAccountAiSettings(),
  component: AiSettingsPage,
});
