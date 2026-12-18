import {
  Collapsible,
  CollapsibleTrigger,
  CollapsiblePanel,
} from "@ui-sdk/solid/collapsible";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { lazy, Loading, onSettled, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import {
  changeAgentPreferences,
  reconcileAgentUsage,
} from "~/data/projects/agent";
import { useAgentThreads } from "~/providers/agent-threads-provider";

const AgentChat = lazy(() => import("./agent-chat"));

export function AgentPanel(props: {
  projectId: string;
  userId: string;
  canReview?: boolean;
  canWrite: boolean;
  beforeSend: () => Promise<void>;
}) {
  const agent = useAgentThreads();
  const { pending, error, config, setConfig, history, run, manage } = agent;

  onSettled(() => agent.start());

  return (
    <section
      aria-label="Agent"
      class="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3"
    >
      <Show when={error()}>
        <p role="alert">{error()}</p>
        <Button
          variant="outline"
          disabled={pending()}
          onClick={() => void agent.reload()}
        >
          Reload agent
        </Button>
      </Show>
      <Show when={config()}>
        {(settings) => (
          <div class="grid gap-3">
            <Show when={!settings().enabled}>
              <p>
                {settings().disabledReason ??
                  "The agent is unavailable for this project."}
              </p>
            </Show>
            <Collapsible class="border-border border p-2">
              <CollapsibleTrigger>Usage and budget</CollapsibleTrigger>
              <CollapsiblePanel keepMounted>
                <p class="mt-2">
                  ${settings().spentDollars.toFixed(2)} charged · $
                  {settings().reservedDollars.toFixed(2)} reserved
                </p>
                <Show when={settings().needsReview}>
                  <p>Some charges are under review.</p>
                </Show>
                <Show
                  when={settings().organization}
                  fallback={
                    <form
                      class="mt-2 flex flex-wrap items-end gap-2"
                      onSubmit={(event) => {
                        event.preventDefault();
                        const cap = Number(
                          new FormData(event.currentTarget).get("cap"),
                        );
                        void run(async () => {
                          setConfig(
                            await changeAgentPreferences(props.projectId, {
                              defaultModel: settings().defaultModel,
                              monthlyCapDollars: cap,
                            }),
                          );
                        });
                      }}
                    >
                      <Field>
                        <FieldLabel>Monthly cap (USD)</FieldLabel>
                        <Input
                          name="cap"
                          type="number"
                          min="0"
                          step="0.01"
                          defaultValue={String(settings().monthlyCapDollars)}
                          required
                        />
                      </Field>
                      <Button
                        variant="outline"
                        type="submit"
                        disabled={pending()}
                      >
                        Save cap
                      </Button>
                    </form>
                  }
                >
                  {(org) => <p class="mt-2">Billed to {org().name}.</p>}
                </Show>
                <Show when={settings().pendingRequests > 0}>
                  <Button
                    variant="outline"
                    class="mt-2"
                    disabled={pending()}
                    onClick={() =>
                      run(async () => {
                        setConfig(await reconcileAgentUsage(props.projectId));
                      })
                    }
                  >
                    Refresh usage
                  </Button>
                </Show>
              </CollapsiblePanel>
            </Collapsible>
            <div class="flex flex-wrap gap-1.5">
              <Button
                variant="outline"
                disabled={pending() || !settings().enabled}
                onClick={() =>
                  manage({
                    kind: "create",
                    mode: props.canWrite
                      ? "edit"
                      : props.canReview
                        ? "review"
                        : "research",
                  })
                }
              >
                New chat
              </Button>
            </div>
            <Loading fallback={<p>Opening chat…</p>}>
              <Show when={history()} keyed>
                {(current) => (
                  <AgentChat
                    projectId={props.projectId}
                    ownerId={props.userId}
                    canWrite={props.canWrite}
                    history={current}
                    config={settings()}
                    beforeSend={props.beforeSend}
                    onChange={manage}
                    onRefresh={agent.afterReply}
                  />
                )}
              </Show>
            </Loading>
          </div>
        )}
      </Show>
      <Show when={pending() && !config()}>
        <p>Loading agent…</p>
      </Show>
    </section>
  );
}
