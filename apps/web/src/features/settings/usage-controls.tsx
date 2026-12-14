import { revalidate } from "@solidjs/router";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { createSignal, For, Show } from "solid-js";

import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { Input } from "#/components/ui/input";
import type { OrganizationAiControls } from "#/features/billing/usage-analytics";
import { formatUsd } from "#/features/billing/usage-format";
import {
  changeUsageControls,
  loadUsage,
  type UsageControl,
} from "#/features/settings/usage";

export function UsageControls(props: {
  dollars: number;
  organization?: { id: string; controls: OrganizationAiControls };
}) {
  const [pending, setPending] = createSignal(false);
  const [status, setStatus] = createSignal("");
  const [error, setError] = createSignal("");

  async function save(data: UsageControl) {
    if (pending()) return;
    setPending(true);
    setStatus("");
    setError("");
    try {
      await changeUsageControls(data);
      revalidate(loadUsage.key);
      setStatus("Usage settings saved.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save usage settings.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section class="border-border grid gap-4 rounded border p-4">
      <h2 class="text-lg font-semibold">AI controls</h2>
      <form
        class="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const dollars = Number(
            new FormData(event.currentTarget).get("dollars"),
          );
          const organizationId = props.organization?.id;
          void save(
            organizationId
              ? { type: "cap", organizationId, dollars }
              : { type: "personal-cap", dollars },
          );
        }}
      >
        <Field class="grid gap-1">
          <FieldLabel>Monthly cap (USD)</FieldLabel>
          <Input
            type="number"
            class="input"
            name="dollars"
            defaultValue={String(props.dollars)}
            min="0"
            step="0.01"
            required
          />
        </Field>
        <Button
          variant="outline"
          class="primary"
          type="submit"
          disabled={pending()}
        >
          Save cap
        </Button>
      </form>
      <Show when={props.organization}>
        {(team) => (
          <>
            <p class="text-sm">
              {formatUsd(team().controls.monthSpentDollars)} charged or reserved
              this month.
            </p>
            <form
              class="grid gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void save({
                  type: "titles",
                  organizationId: team().id,
                  privateChatTitlesVisible: data.has("visible"),
                });
              }}
            >
              <Field class="flex items-center gap-2">
                <Checkbox
                  name="visible"
                  defaultChecked={team().controls.privateChatTitlesVisible}
                />
                <FieldLabel>
                  Show private chat titles to owners and admins
                </FieldLabel>
              </Field>
              <Button
                variant="outline"
                class="secondary justify-self-start"
                type="submit"
                disabled={pending()}
              >
                Save title visibility
              </Button>
            </form>
            <Show
              when={team().controls.models}
              fallback={<p class="text-sm">Model catalog unavailable.</p>}
            >
              {(models) => (
                <form
                  class="grid gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    void save({
                      type: "models",
                      organizationId: team().id,
                      models: data.has("all")
                        ? null
                        : data.getAll("models").map(String),
                    });
                  }}
                >
                  <fieldset class="grid gap-2">
                    <legend class="font-medium">Allowed models</legend>
                    <Field class="flex items-center gap-2">
                      <Checkbox
                        name="all"
                        defaultChecked={team().controls.allowedModels === null}
                      />
                      <FieldLabel>Allow every model</FieldLabel>
                    </Field>
                    <div class="grid max-h-48 gap-2 overflow-auto">
                      <For each={models()}>
                        {(model) => (
                          <Field class="flex items-center gap-2">
                            <Checkbox
                              name="models"
                              value={model.id}
                              defaultChecked={
                                team().controls.allowedModels?.includes(
                                  model.id,
                                ) ?? false
                              }
                              class="border-control-strong grid size-6 shrink-0 place-items-center rounded border"
                            />
                            <FieldLabel>{model.name}</FieldLabel>
                          </Field>
                        )}
                      </For>
                    </div>
                  </fieldset>
                  <Button
                    variant="outline"
                    class="secondary justify-self-start"
                    type="submit"
                    disabled={pending()}
                  >
                    Save allowed models
                  </Button>
                </form>
              )}
            </Show>
            <h3 class="font-medium">Member limits</h3>
            <ul class="divide-divider divide-y">
              <For each={team().controls.members}>
                {(member) => (
                  <li class="py-3">
                    <span>{member.name || member.email}</span>
                    <p class="text-sm">
                      {formatUsd(member.monthSpentDollars)} this month
                    </p>
                    <form
                      class="mt-2 flex flex-wrap items-end gap-3"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const data = new FormData(event.currentTarget);
                        const cap = data.get("cap");
                        void save({
                          type: "member",
                          organizationId: team().id,
                          memberId: member.userId,
                          assistantEnabled: data.has("enabled"),
                          monthlyCapDollars: cap === "" ? null : Number(cap),
                        });
                      }}
                    >
                      <Field class="grid gap-1">
                        <FieldLabel>Monthly cap (USD)</FieldLabel>
                        <Input
                          type="number"
                          name="cap"
                          class="input"
                          defaultValue={String(member.monthlyCapDollars ?? "")}
                          min="0"
                          step="0.01"
                          placeholder="Use organization cap"
                        />
                      </Field>
                      <Field class="flex items-center gap-2">
                        <Checkbox
                          name="enabled"
                          defaultChecked={member.assistantEnabled}
                        />
                        <FieldLabel>Assistant enabled</FieldLabel>
                      </Field>
                      <Button
                        variant="outline"
                        class="secondary"
                        type="submit"
                        disabled={pending()}
                      >
                        Save member limit
                      </Button>
                    </form>
                  </li>
                )}
              </For>
            </ul>
          </>
        )}
      </Show>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <p role="status">{status()}</p>
    </section>
  );
}
