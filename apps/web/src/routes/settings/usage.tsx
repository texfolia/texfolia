import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import type { ReactNode } from "react";
import * as v from "valibot";

import { OptionSelect } from "#components/option-select.tsx";
import { SettingsPage } from "#components/settings/settings-ui.tsx";
import { UsageChart } from "#components/settings/usage-chart.tsx";
import { UsageLimitsForm } from "#components/settings/usage-limits-form.tsx";
import { UsageRecent } from "#components/settings/usage-recent.tsx";
import { UsageShares } from "#components/settings/usage-shares.tsx";
import { Button } from "#components/ui/button.tsx";
import { Card, CardContent } from "#components/ui/card.tsx";
import { UsageBar } from "#components/usage-bar.tsx";
import {
  formatCompileDuration,
  formatStorageBytes,
  formatUsdFromNanos,
  hour,
  nanosPerUsd,
} from "#lib/billing/pricing.ts";
import { type Usage, usageQuery } from "#lib/billing/usage.functions.ts";
import { formatMonth, formatReset, monthPattern } from "#lib/usage-month.ts";
import { usageMeterIds } from "#lib/usage-summary.ts";

export const Route = createFileRoute("/settings/usage")({
  validateSearch: v.object({
    organizationId: v.optional(v.fallback(v.string(), "")),
    month: v.fallback(
      v.optional(v.pipe(v.string(), v.regex(monthPattern))),
      undefined,
    ),
    meter: v.fallback(v.optional(v.picklist(usageMeterIds)), undefined),
  }),
  loaderDeps: ({ search: { organizationId, month } }) => ({
    organizationId,
    month,
  }),
  loader: ({ context: { queryClient }, deps }) =>
    queryClient.ensureQueryData(usageQuery(deps)),
  head: () => ({ meta: [{ title: "Usage | Texfolia" }] }),
  component: UsagePage,
});

const chartScales = {
  ai: [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].map(
    (usd) => usd * nanosPerUsd,
  ),
  compile: [2, 4, 10, 20, 30, 60, 120, 240, 600, 1200, 2400, 6000].map(
    (minutes) => (minutes * hour) / 60,
  ),
};

function UsagePage() {
  const { organizationId, month, meter = "ai" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const usage = useSuspenseQuery(usageQuery({ organizationId, month })).data;
  const { organizations } = usage;
  const exported = new URLSearchParams({
    organizationId: usage.organizationId,
    month: usage.month,
  });

  return (
    <SettingsPage
      title="Usage"
      description={`AI and compile time reset on ${formatReset(usage.currentMonth)}.`}
      actions={
        <>
          {organizations.length > 1 && (
            <OptionSelect
              aria-label="Organization"
              options={organizations.map(({ id, name }) => ({
                value: id,
                label: name,
              }))}
              value={usage.organizationId}
              onValueChange={(organizationId) =>
                navigate({ search: { organizationId, meter } })
              }
            />
          )}
          <Button
            variant="outline"
            render={<a href={`/api/usage/export?${exported}`}>Export CSV</a>}
          />
        </>
      }
    >
      <Tabs
        value={meter}
        onValueChange={(value) => {
          const next = usageMeterIds.find((id) => id === value);
          if (next)
            void navigate({
              search: (search) => ({ ...search, meter: next }),
              replace: true,
              resetScroll: false,
            });
        }}
        className="flex flex-col gap-4"
      >
        <TabsList
          aria-label="What was used"
          className="grid gap-2 sm:grid-cols-3 sm:gap-3"
        >
          {usage.meters.map(({ id, label, usedLabel, limitLabel, percent }) => (
            <TabsTab
              key={id}
              value={id}
              className="bg-card hover:bg-accent/50 data-selected:border-foreground/60 focus-visible:ring-ring/50 flex cursor-pointer flex-col gap-1.5 rounded-xl border p-4 text-start outline-none focus-visible:ring-[3px]"
            >
              <span className="text-muted-foreground text-sm">{label}</span>
              <span className="flex flex-wrap items-baseline gap-x-1.5">
                <span className="text-2xl font-semibold">{usedLabel}</span>{" "}
                <span className="text-muted-foreground text-sm">
                  of {limitLabel}
                </span>
              </span>
              <UsageBar percent={percent} className="mt-1.5" />
            </TabsTab>
          ))}
        </TabsList>
        <TabsPanel value="ai" className="flex flex-col gap-4 outline-none">
          <MonthlyUsage usage={usage} meter="ai" />
        </TabsPanel>
        <TabsPanel value="compile" className="flex flex-col gap-4 outline-none">
          <MonthlyUsage usage={usage} meter="compile" />
        </TabsPanel>
        <TabsPanel value="storage" className="outline-none">
          <StorageUsage usage={usage} />
        </TabsPanel>
      </Tabs>

      {usage.canManage && (
        <UsageLimitsForm
          key={usage.organizationId}
          organizationId={usage.organizationId}
          limits={usage.limits}
        />
      )}
    </SettingsPage>
  );
}

const plural = (count: number, one: string, many: string) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

function MonthlyUsage({
  usage,
  meter,
}: {
  usage: Usage;
  meter: "ai" | "compile";
}) {
  const navigate = Route.useNavigate();
  const isAi = meter === "ai";
  const {
    count,
    amount,
    prepaidNanos,
    days,
    projects,
    models,
    people,
    recent,
  } = usage[meter];
  const format = isAi ? formatUsdFromNanos : formatCompileDuration;
  const showPeople = people.length > 1;
  const needsCredit =
    isAi &&
    usage.limits.aiNanos !== 0 &&
    usage.meters.find(({ id }) => id === "ai")?.limitLabel === "$0.00";

  return (
    <>
      <Card>
        <CardContent className="flex flex-col gap-6">
          <div className="flex min-h-7 flex-wrap items-center gap-3">
            {count > 0 && (
              <h2 className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-lg leading-none font-semibold">
                  {isAi
                    ? plural(count, "reply", "replies")
                    : plural(count, "compile", "compiles")}
                </span>
                <span className="text-muted-foreground text-sm">
                  {[
                    // The meter above already has this month's amount.
                    usage.month !== usage.currentMonth && format(amount),
                    prepaidNanos > 0 &&
                      `${formatUsdFromNanos(prepaidNanos)} from prepaid credit`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </h2>
            )}
            {usage.months.length > 1 ? (
              <OptionSelect
                aria-label="Month"
                className="ms-auto"
                size="sm"
                options={usage.months.map((month) => ({
                  value: month,
                  label: formatMonth(month),
                }))}
                value={usage.month}
                onValueChange={(month) =>
                  navigate({
                    search: (search) => ({ ...search, month }),
                    resetScroll: false,
                  })
                }
              />
            ) : (
              <span className="text-muted-foreground ms-auto text-sm">
                {formatMonth(usage.month)}
              </span>
            )}
          </div>

          {count === 0 ? (
            <Nothing>
              {needsCredit
                ? "The agent needs prepaid credit on this plan."
                : isAi
                  ? "No agent replies this month."
                  : "No compiles this month."}
              {needsCredit && usage.canManage && (
                <Button
                  variant="outline"
                  size="sm"
                  render={
                    <Link
                      to="/settings/billing"
                      search={{ organizationId: usage.organizationId }}
                    >
                      Add credit
                    </Link>
                  }
                />
              )}
            </Nothing>
          ) : (
            <>
              <UsageChart
                label={isAi ? "AI cost by day" : "Compile time by day"}
                month={usage.month}
                days={days}
                steps={chartScales[meter]}
                format={format}
              />
              <div className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
                <UsageShares
                  title="Projects"
                  shares={projects}
                  format={format}
                  linked
                />
                {isAi && (
                  <UsageShares title="Models" shares={models} format={format} />
                )}
                {showPeople && (
                  <UsageShares title="People" shares={people} format={format} />
                )}
              </div>
            </>
          )}
        </CardContent>
      </Card>
      {recent.length > 0 && (
        <UsageRecent meter={meter} entries={recent} showPeople={showPeople} />
      )}
    </>
  );
}

function StorageUsage({ usage: { storage } }: { usage: Usage }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-6">
        {storage.prepaidNanos > 0 && (
          <p className="text-muted-foreground text-sm">
            {formatUsdFromNanos(storage.prepaidNanos)} of prepaid credit this
            month
          </p>
        )}
        {storage.projects.length ? (
          <UsageShares
            title="Projects"
            shares={storage.projects}
            format={formatStorageBytes}
            linked
          />
        ) : (
          <Nothing>No files stored.</Nothing>
        )}
      </CardContent>
    </Card>
  );
}

function Nothing({ children }: { children: ReactNode }) {
  return (
    <div className="text-muted-foreground flex h-40 flex-col items-center justify-center gap-3 text-sm">
      {children}
    </div>
  );
}
