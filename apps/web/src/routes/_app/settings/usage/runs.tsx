import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import * as v from "valibot";

import { runsQuery, runStatuses } from "#lib/billing/usage.functions.ts";
import { LocalDate } from "#lib/components/local-date.tsx";
import {
  scopeLinkClass,
  ScopeLinks,
  SettingsPage,
} from "#lib/components/settings/settings-ui.tsx";
import { Badge } from "#lib/components/ui/badge.tsx";
import * as Breadcrumb from "#lib/components/ui/breadcrumb.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Frame from "#lib/components/ui/frame.tsx";
import * as Table from "#lib/components/ui/table.tsx";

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
        <Breadcrumb.Root>
          <Breadcrumb.List>
            <Breadcrumb.Item>
              <Link to="/settings/usage" className={Breadcrumb.linkClass}>
                Usage
              </Link>
            </Breadcrumb.Item>
            <Breadcrumb.Separator />
            <Breadcrumb.Item>
              <Breadcrumb.Page>AI runs</Breadcrumb.Page>
            </Breadcrumb.Item>
          </Breadcrumb.List>
        </Breadcrumb.Root>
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
            size="sm"
            render={<a href="/api/usage/runs/export">Export CSV</a>}
          />
        </>
      }
    >
      <Frame.Root>
        <Frame.Panel flush>
          <Table.Root flush>
            <Table.Header>
              <Table.Row>
                <Table.Head>When</Table.Head>
                <Table.Head>Project</Table.Head>
                <Table.Head>Model</Table.Head>
                <Table.Head>Status</Table.Head>
                <Table.Head className="text-right">Duration</Table.Head>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              {runs.length === 0 && (
                <Table.Row>
                  <Table.Cell
                    colSpan={5}
                    className="text-muted-foreground p-6 text-center text-[0.8125rem]"
                  >
                    No AI runs in this period.
                  </Table.Cell>
                </Table.Row>
              )}
              {runs.map((run) => (
                <Table.Row key={run.id}>
                  <Table.Cell className="text-muted-foreground text-[0.8125rem] tabular-nums">
                    <LocalDate value={run.startedAt} show="time" />
                  </Table.Cell>
                  <Table.Cell>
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
                  </Table.Cell>
                  <Table.Cell className="text-muted-foreground font-mono text-xs">
                    {run.model}
                  </Table.Cell>
                  <Table.Cell>
                    <Badge
                      variant={
                        run.status === "completed"
                          ? "success"
                          : run.status === "failed"
                            ? "error"
                            : "info"
                      }
                      size="sm"
                    >
                      {run.status}
                    </Badge>
                  </Table.Cell>
                  <Table.Cell className="text-muted-foreground text-right text-[0.8125rem] tabular-nums">
                    {run.durationMs === null ? "—" : `${run.durationMs}ms`}
                  </Table.Cell>
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Root>
        </Frame.Panel>
      </Frame.Root>
    </SettingsPage>
  );
}
