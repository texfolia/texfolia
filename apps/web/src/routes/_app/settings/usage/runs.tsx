import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import * as v from "valibot";

import { LocalDate } from "#components/local-date.tsx";
import {
  scopeLinkClass,
  ScopeLinks,
  SettingsPage,
} from "#components/settings/settings-ui.tsx";
import { Badge } from "#components/ui/badge.tsx";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "#components/ui/breadcrumb.tsx";
import {} from "#components/ui/breadcrumb.tsx";
import { Button } from "#components/ui/button.tsx";
import { Card, CardContent } from "#components/ui/card.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#components/ui/table.tsx";
import { runsQuery, runStatuses } from "#lib/billing/usage.functions.ts";

export const Route = createFileRoute("/_app/settings/usage/runs")({
  validateSearch: v.object({
    status: v.optional(v.fallback(v.picklist(runStatuses), "completed")),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps }) =>
    queryClient.ensureQueryData(runsQuery(deps.status)),
  head: () => ({ meta: [{ title: "AI runs | Texfolia" }] }),
  component: RunsPage,
});

function RunsPage() {
  const { status } = Route.useSearch();
  const runs = useSuspenseQuery(runsQuery(status)).data;

  return (
    <SettingsPage
      title="AI assistant runs"
      description="Inspect individual model runs, durations, and statuses."
      breadcrumb={
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink render={<Link to="/settings/usage" />}>
                Usage
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>AI runs</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      }
      actions={
        <>
          <ScopeLinks label="Filter runs by status">
            {[undefined, ...runStatuses].map((one) => (
              <Link
                key={one ?? "all"}
                to="/settings/usage/runs"
                search={{ status: one }}
                className={`${scopeLinkClass} capitalize`}
                data-current={one === status ? "" : undefined}
              >
                {one ?? "all"}
              </Link>
            ))}
          </ScopeLinks>
          <Button
            variant="outline"
            render={<a href="/api/usage/runs/export">Export CSV</a>}
          />
        </>
      }
    >
      <Card>
        <CardContent className="px-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Project</TableHead>
                <TableHead>Model</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Duration</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {runs.length === 0 && (
                <TableRow>
                  <TableCell
                    colSpan={5}
                    className="text-muted-foreground p-6 text-center text-[0.8125rem]"
                  >
                    No AI runs in this period.
                  </TableCell>
                </TableRow>
              )}
              {runs.map((run) => (
                <TableRow key={run.id}>
                  <TableCell className="text-muted-foreground text-[0.8125rem] tabular-nums">
                    <LocalDate value={run.startedAt} show="time" />
                  </TableCell>
                  <TableCell>
                    <Link
                      to="/project/$projectId"
                      params={{ projectId: run.projectId }}
                      className="text-sm font-medium hover:underline"
                    >
                      {run.projectName}
                    </Link>
                    {run.prompt && (
                      <p className="text-muted-foreground text-xs">
                        {run.prompt}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground font-mono text-xs">
                    {run.model}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        run.status === "completed"
                          ? "success"
                          : run.status === "failed"
                            ? "destructive"
                            : "info"
                      }
                    >
                      {run.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-right text-[0.8125rem] tabular-nums">
                    {run.durationMs === null ? "—" : `${run.durationMs}ms`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </SettingsPage>
  );
}
