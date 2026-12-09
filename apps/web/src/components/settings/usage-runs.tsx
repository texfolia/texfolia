import {
  IconArrowLeft,
  IconChevronDown,
  IconChevronRight,
  IconDownload,
  IconX,
} from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { Badge } from "@texfolia/ui/components/badge";
import { Button } from "@texfolia/ui/components/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@texfolia/ui/components/table";
import { Fragment, useEffect, useState } from "react";

import {
  getUsageRunRequests,
  getUsageRuns,
} from "#/lib/billing/billing.functions";
import type {
  UsagePeriod,
  UsageRun,
  UsageRunFilters,
  UsageRunRequest,
  UsageRunsPage,
} from "#/lib/billing/usage-analytics";

import {
  formatCompactNumber,
  formatUsd,
  type UsageRunsSearch,
} from "./usage-format";

const PERIOD_OPTIONS: { id: UsagePeriod; label: string }[] = [
  { id: "current_month", label: "This month" },
  { id: "previous_month", label: "Last month" },
  { id: "last_30_days", label: "Last 30 days" },
  { id: "last_90_days", label: "Last 90 days" },
];

const timeFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
});

const statusLabels: Record<UsageRun["status"], string> = {
  running: "Running",
  succeeded: "Done",
  failed: "Failed",
  aborted: "Stopped",
};

const requestStatusLabels: Record<UsageRunRequest["status"], string> = {
  pending: "Pricing",
  priced: "Priced",
  reported: "Billed",
  needs_review: "Needs review",
};

function formatDuration(ms: number | null) {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  return seconds < 60
    ? `${seconds.toFixed(1)} s`
    : `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
}

const filterNames: Record<keyof UsageRunFilters, string> = {
  memberId: "Member",
  projectId: "Project",
  threadId: "Chat",
  model: "Model",
  provider: "Provider",
};

/** A filter's label: the name a loaded run gives its ID, else the raw value. */
function filterLabel(
  key: keyof UsageRunFilters,
  value: string,
  runs: UsageRun[],
) {
  const run = runs[0];
  if (!run) return value;
  if (key === "memberId") return run.memberEmail || run.memberName;
  if (key === "projectId") return run.projectName;
  if (key === "threadId") return run.chatTitle ?? value;
  return value;
}

function RunRequests({
  organizationId,
  runId,
}: {
  organizationId?: string;
  runId: string;
}) {
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "error"; message: string }
    | { kind: "ready"; requests: UsageRunRequest[] }
  >({ kind: "loading" });
  useEffect(() => {
    let current = true;
    void getUsageRunRequests({ data: { organizationId, runId } })
      .then((requests) => {
        if (current) setState({ kind: "ready", requests });
      })
      .catch((cause: unknown) => {
        if (current)
          setState({
            kind: "error",
            message:
              cause instanceof Error
                ? cause.message
                : "Could not load this run's requests.",
          });
      });
    return () => {
      current = false;
    };
  }, [organizationId, runId]);
  if (state.kind === "loading")
    return (
      <p role="status" className="text-muted-foreground text-xs">
        Loading requests…
      </p>
    );
  if (state.kind === "error")
    return (
      <p role="alert" className="text-destructive text-xs">
        {state.message}
      </p>
    );
  if (!state.requests.length)
    return <p className="text-muted-foreground text-xs">No requests.</p>;
  return (
    <Table aria-label="Requests in this run">
      <TableHeader>
        <TableRow>
          <TableHead>Time</TableHead>
          <TableHead>Model</TableHead>
          <TableHead>Provider</TableHead>
          <TableHead className="text-right">Input</TableHead>
          <TableHead className="text-right">Cached</TableHead>
          <TableHead className="text-right">Cache writes</TableHead>
          <TableHead className="text-right">Output</TableHead>
          <TableHead className="text-right">Cost</TableHead>
          <TableHead className="text-right">Duration</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {state.requests.map((request) => (
          <TableRow key={request.id}>
            <TableCell className="text-xs whitespace-nowrap">
              {timeFormatter.format(new Date(request.createdAt))}
            </TableCell>
            <TableCell className="font-mono text-xs">{request.model}</TableCell>
            <TableCell className="text-xs">{request.provider ?? "—"}</TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {request.inputTokens?.toLocaleString() ?? "—"}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {request.cachedInputTokens?.toLocaleString() ?? "—"}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {request.cacheWriteInputTokens?.toLocaleString() ?? "—"}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {request.outputTokens?.toLocaleString() ?? "—"}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {request.chargedDollars === null
                ? `${formatUsd(request.reservedDollars)} reserved`
                : formatUsd(request.chargedDollars)}
            </TableCell>
            <TableCell className="text-right text-xs tabular-nums">
              {formatDuration(request.durationMs)}
            </TableCell>
            <TableCell className="text-xs">
              {requestStatusLabels[request.status]}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/**
 * The usage detail view: one assistant turn per row, newest first, narrowed by
 * the filters a breakdown row or a clicked cell sets. A run expands into the
 * model requests it made.
 */
export function UsageRunsView({
  page: firstPage,
  search,
}: {
  page: UsageRunsPage;
  search: UsageRunsSearch;
}) {
  const [runs, setRuns] = useState(firstPage.runs);
  const [cursor, setCursor] = useState(firstPage.nextCursor);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const { organizationId, period = "current_month", ...filters } = search;
  const active = (Object.keys(filterNames) as (keyof UsageRunFilters)[]).filter(
    (key) => filters[key],
  );
  const exportParams = new URLSearchParams({ period });
  for (const [key, value] of Object.entries({ organizationId, ...filters }))
    if (value) exportParams.set(key, value);
  const showMember = firstPage.scope === "organization";

  async function loadMore() {
    if (!cursor) return;
    setLoading(true);
    setError("");
    try {
      const next = await getUsageRuns({
        data: { organizationId, period, filters, cursor },
      });
      setRuns((current) => [...current, ...next.runs]);
      setCursor(next.nextCursor);
    } catch (cause: unknown) {
      setError(
        cause instanceof Error ? cause.message : "Could not load more runs.",
      );
    } finally {
      setLoading(false);
    }
  }

  const toggle = (id: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const filterLink = (
    value: Partial<UsageRunFilters>,
    children: React.ReactNode,
    className = "",
  ) => (
    <Link
      to="/settings/usage/runs"
      search={{ ...search, ...value }}
      className={`underline-offset-4 hover:underline ${className}`}
    >
      {children}
    </Link>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex flex-col gap-1">
          <Link
            to="/settings/usage"
            search={{ organizationId, period, provider: filters.provider }}
            className="text-muted-foreground flex items-center gap-1 text-sm hover:underline"
          >
            <IconArrowLeft aria-hidden="true" className="size-4" />
            Usage
          </Link>
          <h2 className="text-xl font-semibold">AI runs</h2>
          <p className="text-muted-foreground text-sm">
            {firstPage.payerLabel} · {firstPage.period.label} · One row per
            assistant turn. Costs are pre-tax.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          render={
            <a
              href={`/api/usage/runs/export?${exportParams.toString()}`}
              download
              aria-label="Export runs CSV"
            />
          }
        >
          <IconDownload data-icon="inline-start" />
          Export CSV
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="flex flex-wrap items-center gap-2"
          aria-label="Filters"
          role="group"
        >
          {active.length === 0 ? (
            <span className="text-muted-foreground text-sm">
              All runs. Select a member, project, chat, model or provider to
              filter.
            </span>
          ) : (
            active.map((key) => (
              <Badge key={key} variant="secondary" className="gap-1">
                {filterNames[key]}: {filterLabel(key, filters[key]!, runs)}
                <Link
                  to="/settings/usage/runs"
                  search={{ ...search, [key]: undefined }}
                  aria-label={`Remove ${filterNames[key].toLowerCase()} filter`}
                  className="hover:text-foreground"
                >
                  <IconX aria-hidden="true" className="size-3" />
                </Link>
              </Badge>
            ))
          )}
        </div>
        <div
          role="group"
          aria-label="Time period"
          className="flex flex-wrap gap-1.5"
        >
          {PERIOD_OPTIONS.map((option) => (
            <Button
              key={option.id}
              size="sm"
              variant={period === option.id ? "secondary" : "ghost"}
              render={
                <Link
                  to="/settings/usage/runs"
                  search={{ ...search, period: option.id }}
                />
              }
            >
              {option.label}
            </Button>
          ))}
        </div>
      </div>

      {runs.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No AI runs match in this period.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <span className="sr-only">Requests</span>
              </TableHead>
              <TableHead>Time</TableHead>
              {showMember && <TableHead>Member</TableHead>}
              <TableHead>Project</TableHead>
              <TableHead>Chat</TableHead>
              <TableHead>Model</TableHead>
              <TableHead>Provider</TableHead>
              <TableHead className="text-right">Input</TableHead>
              <TableHead className="text-right">Cached</TableHead>
              <TableHead className="text-right">Output</TableHead>
              <TableHead className="text-right">Cost</TableHead>
              <TableHead className="text-right">Duration</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {runs.map((run) => {
              const expanded = open.has(run.id);
              return (
                <Fragment key={run.id}>
                  <TableRow>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-expanded={expanded}
                        aria-label={`${expanded ? "Hide" : "Show"} ${run.requests} ${run.requests === 1 ? "request" : "requests"}`}
                        onClick={() => toggle(run.id)}
                      >
                        {expanded ? <IconChevronDown /> : <IconChevronRight />}
                      </Button>
                    </TableCell>
                    <TableCell className="text-xs whitespace-nowrap">
                      {timeFormatter.format(new Date(run.createdAt))}
                    </TableCell>
                    {showMember && (
                      <TableCell className="text-xs">
                        {filterLink(
                          { memberId: run.userId },
                          run.memberName || run.memberEmail,
                        )}
                      </TableCell>
                    )}
                    <TableCell className="max-w-40 truncate text-xs">
                      {filterLink(
                        { projectId: run.projectId },
                        run.projectName,
                      )}
                    </TableCell>
                    <TableCell className="max-w-48 truncate text-xs">
                      {run.threadId && run.chatTitle
                        ? filterLink({ threadId: run.threadId }, run.chatTitle)
                        : "—"}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {filterLink({ model: run.model }, run.model)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {run.provider
                        ? filterLink({ provider: run.provider }, run.provider)
                        : "—"}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {formatCompactNumber(run.inputTokens)}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {formatCompactNumber(run.cachedInputTokens)}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {formatCompactNumber(run.outputTokens)}
                    </TableCell>
                    <TableCell
                      className="text-right text-xs tabular-nums"
                      title={
                        run.reservedDollars > 0
                          ? `${formatUsd(run.reservedDollars)} reserved until priced`
                          : undefined
                      }
                    >
                      {formatUsd(run.chargedDollars + run.reservedDollars)}
                      {run.pendingRequests > 0 && (
                        <span className="text-muted-foreground">*</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right text-xs tabular-nums">
                      {formatDuration(run.durationMs)}
                    </TableCell>
                    <TableCell className="text-xs">
                      {statusLabels[run.status]}
                    </TableCell>
                  </TableRow>
                  {expanded && (
                    <TableRow>
                      <TableCell
                        colSpan={showMember ? 13 : 12}
                        className="bg-muted/30"
                      >
                        <RunRequests
                          organizationId={organizationId}
                          runId={run.id}
                        />
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {cursor && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void loadMore()}
            disabled={loading}
          >
            {loading ? "Loading…" : "Load more"}
          </Button>
        )}
        {runs.some((run) => run.pendingRequests > 0) && (
          <p className="text-muted-foreground text-xs">
            * Includes reserved spend for requests still being priced.
          </p>
        )}
        {error && (
          <p role="alert" className="text-destructive text-xs">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
