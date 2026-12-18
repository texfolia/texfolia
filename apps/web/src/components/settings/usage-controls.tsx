import { revalidate } from "@solidjs/router";
import { Checkbox, CheckboxIndicator } from "@ui-sdk/solid/checkbox";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { createSignal, For, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { NumberField } from "~/components/ui/number-field";
import {
  changeUsageControls,
  loadUsage,
  type UsageControl,
} from "~/data/settings/usage";
import type { OrganizationAiControls } from "~/lib/billing/usage-analytics";
import { formatUsd } from "~/lib/billing/usage-format";

import styles from "./settings.module.css";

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
    <section class={styles.panel}>
      <h2>AI controls</h2>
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
          <NumberField
            name="dollars"
            defaultValue={props.dollars}
            min={0}
            step={0.01}
            format={{ style: "currency", currency: "USD" }}
            required
          />
        </Field>
        <Button type="submit" disabled={pending()}>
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
              <Field class="flex flex-row items-center gap-2">
                <Switch
                  name="visible"
                  defaultChecked={team().controls.privateChatTitlesVisible}
                >
                  <SwitchThumb />
                </Switch>
                <FieldLabel>
                  Show private chat titles to owners and admins
                </FieldLabel>
              </Field>
              <Button
                variant="outline"
                class="justify-self-start"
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
                    <Field class="flex flex-row items-center gap-2">
                      <Switch
                        name="all"
                        defaultChecked={team().controls.allowedModels === null}
                      >
                        <SwitchThumb />
                      </Switch>
                      <FieldLabel>Allow every model</FieldLabel>
                    </Field>
                    <div class="grid max-h-48 gap-2 overflow-auto">
                      <For each={models()}>
                        {(model) => (
                          <Field class="flex flex-row items-center gap-2">
                            <Checkbox
                              name="models"
                              value={model.id}
                              defaultChecked={
                                team().controls.allowedModels?.includes(
                                  model.id,
                                ) ?? false
                              }
                              class="shrink-0"
                            >
                              <CheckboxIndicator />
                            </Checkbox>
                            <FieldLabel>{model.name}</FieldLabel>
                          </Field>
                        )}
                      </For>
                    </div>
                  </fieldset>
                  <Button
                    variant="outline"
                    class="justify-self-start"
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
                          agentEnabled: data.has("enabled"),
                          monthlyCapDollars: cap === "" ? null : Number(cap),
                        });
                      }}
                    >
                      <Field class="grid gap-1">
                        <FieldLabel>Monthly cap (USD)</FieldLabel>
                        <NumberField
                          name="cap"
                          defaultValue={member.monthlyCapDollars ?? null}
                          min={0}
                          step={0.01}
                          format={{ style: "currency", currency: "USD" }}
                          placeholder="Use organization cap"
                        />
                      </Field>
                      <Field class="flex flex-row items-center gap-2">
                        <Switch
                          name="enabled"
                          defaultChecked={member.agentEnabled}
                        >
                          <SwitchThumb />
                        </Switch>
                        <FieldLabel>Agent enabled</FieldLabel>
                      </Field>
                      <Button
                        variant="outline"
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
