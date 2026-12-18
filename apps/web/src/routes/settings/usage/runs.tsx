import { useLocation } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { createMemo, createSignal, Show } from "solid-js";

import { SettingsFrame } from "~/components/settings/settings-frame";
import { UsageTable, usageUrl } from "~/components/settings/usage-table";
import { Button } from "~/components/ui/button";
import {
  loadUsageRuns,
  readRunRequests,
  usageSearch,
} from "~/data/settings/usage";
import {
  usageRunFilterKeys,
  type UsageRunRequest,
} from "~/lib/billing/usage-analytics";
import { formatUsd } from "~/lib/billing/usage-format";

import styles from "~/components/settings/settings.module.css";

const path = "/settings/usage/runs";
const filterLabels = {
  memberId: "Member",
  projectId: "Project",
  model: "Model",
  provider: "Provider",
  threadId: "Chat",
};

export default function UsageRuns() {
  const location = useLocation();
  const data = createMemo(() => loadUsageRuns(location.search));
  const filters = createMemo(() => usageSearch(location.search).filters);
  const [details, setDetails] = createSignal<{
    id: string;
    label: string;
    requests: UsageRunRequest[];
  }>();
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  useHead({ tag: "title", props: { children: "AI runs | Texfolia" } });

  async function open(runId: string, label: string) {
    if (loading()) return;
    setLoading(true);
    setError("");
    try {
      const organizationId = data().organization?.id;
      const requests = await readRunRequests({
        ...(organizationId ? { organizationId } : {}),
        runId,
      });
      setDetails({ id: runId, label, requests });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load model requests.",
      );
    } finally {
      setLoading(false);
    }
  }

  const reset = {
    cursor: null,
    memberId: null,
    projectId: null,
    model: null,
    provider: null,
    threadId: null,
  };
  return (
    <SettingsFrame title="AI runs">
      <div class={styles.stack}>
        <header class={styles.panel}>
          <p class="text-sm">
            {data().payerLabel} · {data().period.label}
          </p>
          <nav class="flex gap-3 text-sm" aria-label="AI runs">
            <a
              class="underline"
              href={usageUrl("/settings/usage", location.search, reset)}
            >
              Usage overview
            </a>
            <a
              class="underline"
              href={usageUrl("/api/usage/runs/export", location.search, {
                cursor: null,
              })}
            >
              Download AI runs CSV
            </a>
          </nav>
        </header>
        <Show when={Object.values(filters()).some(Boolean)}>
          <p class="text-sm">
            {usageRunFilterKeys
              .flatMap((key) =>
                filters()[key]
                  ? [`${filterLabels[key]} ${filters()[key]}`]
                  : [],
              )
              .join(" · ")}{" "}
            <a class="underline" href={usageUrl(path, location.search, reset)}>
              Clear filters
            </a>
          </p>
        </Show>
        <UsageTable
          title="Runs"
          columns={[
            "Started (UTC)",
            "Project",
            "Model",
            "Status",
            "Charged",
            "Requests",
          ]}
          rows={data().runs.map((run) => [
            new Date(run.createdAt)
              .toISOString()
              .slice(0, 16)
              .replace("T", " "),
            <a class="underline" href={`/project/${run.projectId}`}>
              {run.projectName}
            </a>,
            run.model,
            run.status,
            formatUsd(run.chargedDollars),
            <Button
              variant="outline"
              aria-label={`View requests for ${run.chatTitle || run.id}`}
              disabled={loading()}
              onClick={() => open(run.id, run.chatTitle || run.projectName)}
            >
              {run.requests}
            </Button>,
          ])}
          empty="No AI runs in this period."
        />
        <Show when={data().nextCursor}>
          {(cursor) => (
            <a
              class="underline"
              href={usageUrl(path, location.search, { cursor: cursor() })}
            >
              Next page
            </a>
          )}
        </Show>
        <Show when={error()}>
          <p role="alert">{error()}</p>
        </Show>
        <Show when={details()}>
          {(detail) => (
            <div class="grid gap-3">
              <Button
                variant="outline"
                class="justify-self-start"
                onClick={() => setDetails(undefined)}
              >
                Close requests
              </Button>
              <UsageTable
                title={`Requests for ${detail().label}`}
                columns={[
                  "Model",
                  "Provider",
                  "Status",
                  "Input tokens",
                  "Output tokens",
                  "Charged",
                ]}
                rows={detail().requests.map((request) => [
                  request.model,
                  request.provider ?? "Unspecified",
                  request.status,
                  request.inputTokens ?? "Pending",
                  request.outputTokens ?? "Pending",
                  request.chargedDollars === null
                    ? "Pending"
                    : formatUsd(request.chargedDollars),
                ])}
              />
            </div>
          )}
        </Show>
      </div>
    </SettingsFrame>
  );
}
