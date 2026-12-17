import { useLocation } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { createMemo, For, Show } from "solid-js";

import { SettingsFrame } from "~/components/settings/settings-frame";
import { UsageControls } from "~/components/settings/usage-controls";
import { UsageTable, usageUrl } from "~/components/settings/usage-table";
import { loadUsage } from "~/data/settings/usage";
import { usagePeriods } from "~/lib/billing/usage-analytics";
import {
  formatCompactNumber,
  formatHitRate,
  formatUsd,
} from "~/lib/billing/usage-format";

import dashboard from "~/styles/dashboard.module.css";
import styles from "~/styles/settings.module.css";

const periodNames = [
  "This month",
  "Last month",
  "Last 30 days",
  "Last 90 days",
];

export default function Usage() {
  const location = useLocation();
  const data = createMemo(() => loadUsage(location.search));
  const link = (patch: Record<string, string | null | undefined>) =>
    usageUrl("/settings/usage", location.search, patch);
  const runs = (patch: Record<string, string | null | undefined> = {}) =>
    usageUrl("/settings/usage/runs", location.search, {
      cursor: null,
      ...patch,
    });
  useHead({ tag: "title", props: { children: "Usage | Texfolia" } });

  return (
    <SettingsFrame title="Usage">
      <div class={styles.stack}>
        <header class={styles.panel}>
          <nav class="flex flex-wrap gap-2" aria-label="Usage account">
            <a
              class={dashboard.filter}
              href={link({ organizationId: null, provider: null })}
              aria-current={data().scope === "personal" ? "page" : undefined}
            >
              Personal
            </a>
            <For each={data().organizations}>
              {(org) => (
                <a
                  class={dashboard.filter}
                  href={link({ organizationId: org.id, provider: null })}
                  aria-current={
                    data().organization?.id === org.id ? "page" : undefined
                  }
                >
                  {org.name}
                </a>
              )}
            </For>
          </nav>
          <nav class="flex flex-wrap gap-2" aria-label="Usage period">
            <For each={usagePeriods}>
              {(period, index) => (
                <a
                  class={dashboard.filter}
                  href={link({ period })}
                  aria-current={
                    data().period.id === period ? "page" : undefined
                  }
                >
                  {periodNames[index()]}
                </a>
              )}
            </For>
          </nav>
          <div class="flex flex-wrap gap-3 text-sm">
            <a class="underline" href={runs()}>
              AI runs
            </a>
            <a
              class="underline"
              href={usageUrl("/api/usage/export", location.search)}
            >
              Download usage CSV
            </a>
          </div>
        </header>
        <dl class={[styles.panel, "tabular-nums sm:grid-cols-3"]}>
          <div>
            <dt>AI spend</dt>
            <dd class="text-xl font-semibold">
              {formatUsd(data().ai.spentDollars)}
            </dd>
            <dd class="text-sm">
              {formatUsd(data().ai.reservedDollars)} reserved
            </dd>
          </div>
          <div>
            <dt>Compiles</dt>
            <dd class="text-xl font-semibold">{data().compiles.total}</dd>
            <dd class="text-sm">{data().compiles.totalMinutes} minutes</dd>
          </div>
          <div>
            <dt>Source storage</dt>
            <dd class="text-xl font-semibold">
              {formatCompactNumber(Number(data().storage.sourceBytes))} bytes
            </dd>
            <dd class="text-sm">{data().storage.projectCount} projects</dd>
          </div>
        </dl>
        <p class="text-muted-foreground text-sm">
          AI requests used {formatCompactNumber(data().ai.totalInputTokens)}{" "}
          input tokens and {formatCompactNumber(data().ai.totalOutputTokens)}{" "}
          output tokens. Prompt-cache hit rate {formatHitRate(data().ai.cache)}.
        </p>
        <Show when={data().ai.provider}>
          {(provider) => (
            <p class="text-sm">
              AI provider {provider()}{" "}
              <a class="underline" href={link({ provider: null })}>
                Clear filter
              </a>
            </p>
          )}
        </Show>
        <Show when={data().ai.needsReview}>
          <p role="status">Some AI charges are under review.</p>
        </Show>
        <UsageTable
          title="AI by provider"
          columns={["Provider", "Requests", "Charged", "Actions"]}
          rows={data().ai.byProvider.map((row) => [
            row.provider ?? "Unspecified",
            row.requests,
            formatUsd(row.chargedDollars),
            row.provider ? (
              <div class="flex gap-2">
                <a class="underline" href={link({ provider: row.provider })}>
                  Filter
                </a>
                <a class="underline" href={runs({ provider: row.provider })}>
                  Runs
                </a>
              </div>
            ) : (
              ""
            ),
          ])}
        />
        <UsageTable
          title="AI by model"
          columns={["Model", "Requests", "Charged", "Cache savings"]}
          rows={data().ai.byModel.map((row) => [
            <a class="underline" href={runs({ model: row.model })}>
              {row.model}
            </a>,
            row.requests,
            formatUsd(row.chargedDollars),
            row.cacheSavingsDollars === null
              ? "Unavailable"
              : formatUsd(row.cacheSavingsDollars),
          ])}
        />
        <UsageTable
          title="AI by project"
          columns={["Project", "Requests", "Charged"]}
          rows={data().ai.byProject.map((row) => [
            <a class="underline" href={runs({ projectId: row.projectId })}>
              {row.projectName}
            </a>,
            row.requests,
            formatUsd(row.chargedDollars),
          ])}
        />
        <Show when={data().scope === "organization"}>
          <UsageTable
            title="AI by member"
            columns={["Member", "Requests", "Charged"]}
            rows={data().ai.byMember.map((row) => [
              <a class="underline" href={runs({ memberId: row.userId })}>
                {row.name || row.email}
              </a>,
              row.requests,
              formatUsd(row.chargedDollars),
            ])}
          />
        </Show>
        <UsageTable
          title="AI by day"
          columns={["Date", "Requests", "Charged", "Reserved"]}
          rows={data().ai.daily.map((row) => [
            row.date,
            row.requests,
            formatUsd(row.chargedDollars),
            formatUsd(row.reservedDollars),
          ])}
        />
        <UsageTable
          title="Compiles by project"
          columns={["Project", "Succeeded", "Failed", "Minutes"]}
          rows={data().compiles.byProject.map((row) => [
            row.projectName,
            row.succeeded,
            row.failed,
            row.minutes,
          ])}
        />
        <UsageTable
          title="Compiles by day"
          columns={["Date", "Succeeded", "Failed", "Minutes"]}
          rows={data().compiles.daily.map((row) => [
            row.date,
            row.succeeded,
            row.failed,
            row.minutes,
          ])}
        />
        <UsageTable
          title="Storage by project"
          columns={["Project", "Bytes"]}
          rows={data().storage.byProject.map((row) => [
            row.projectName,
            formatCompactNumber(Number(row.sourceBytes)),
          ])}
        />
        <Show when={data().seats}>
          {(seats) => (
            <UsageTable
              title="Seat history"
              columns={["Date", "Seats"]}
              rows={seats().history.map((row) => [row.date, row.seats])}
            />
          )}
        </Show>
        <Show when={data().scope === "personal" || data().controls}>
          <UsageControls
            dollars={
              data().controls?.monthlyCapDollars ?? data().ai.monthlyCapDollars
            }
            organization={(() => {
              const { controls, organization } = data();
              return controls && organization
                ? { id: organization.id, controls }
                : undefined;
            })()}
          />
        </Show>
        <UsageTable
          title="Invoices"
          columns={["Invoice", "Status", "Total"]}
          rows={data().billing.invoices.items.map((invoice) => [
            invoice.hostedInvoiceUrl ? (
              <a class="underline" href={invoice.hostedInvoiceUrl}>
                {invoice.number ?? invoice.createdAt}
              </a>
            ) : (
              (invoice.number ?? invoice.createdAt)
            ),
            invoice.status ?? "Unavailable",
            new Intl.NumberFormat("en-US", {
              style: "currency",
              currency: invoice.currency.toUpperCase(),
            }).format(invoice.totalDollars),
          ])}
          empty={data().billing.invoices.note ?? "No invoices."}
        />
      </div>
    </SettingsFrame>
  );
}
