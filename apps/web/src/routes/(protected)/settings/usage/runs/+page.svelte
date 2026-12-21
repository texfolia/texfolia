<script lang="ts">
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import * as Breadcrumb from "#lib/components/ui/breadcrumb/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Frame from "#lib/components/ui/frame/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";

  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();

  const statuses = ["all", "succeeded", "failed", "running"] as const;
</script>

<svelte:head><title>AI Runs | Texfolia</title></svelte:head>

<div class="flex flex-col gap-6">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="flex flex-col gap-1">
      <Breadcrumb.Root>
        <Breadcrumb.List>
          <Breadcrumb.Item>
            <Breadcrumb.Link href="/settings/usage">Usage</Breadcrumb.Link>
          </Breadcrumb.Item>
          <Breadcrumb.Separator />
          <Breadcrumb.Item>
            <Breadcrumb.Page>AI runs</Breadcrumb.Page>
          </Breadcrumb.Item>
        </Breadcrumb.List>
      </Breadcrumb.Root>
      <h1 class="text-xl font-semibold tracking-tight">AI assistant runs</h1>
      <p class="text-muted-foreground text-[0.8125rem]">
        Inspect individual model runs, durations, and statuses.
      </p>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <nav
        aria-label="Filter runs by status"
        class="bg-muted inline-flex items-center gap-0.5 rounded-lg p-0.5"
      >
        {#each statuses as st (st)}
          <a
            href={st === "all"
              ? "/settings/usage/runs"
              : `/settings/usage/runs?status=${st}`}
            class="rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors {data.statusFilter ===
            st
              ? 'bg-background text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'}"
          >
            {st}
          </a>
        {/each}
      </nav>
      <Button href="/api/usage/runs/export" variant="outline" size="sm">
        Export CSV
      </Button>
    </div>
  </header>

  <Frame.Root>
    <Frame.Panel flush>
      <Table.Root flush>
        <Table.Header>
          <Table.Row>
            <Table.Head>When</Table.Head>
            <Table.Head>Project</Table.Head>
            <Table.Head>Model</Table.Head>
            <Table.Head>Status</Table.Head>
            <Table.Head class="text-right">Duration</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#if data.runs.length === 0}
            <Table.Row>
              <Table.Cell
                colspan={5}
                class="text-muted-foreground p-6 text-center text-[0.8125rem]"
              >
                No AI runs in this period.
              </Table.Cell>
            </Table.Row>
          {:else}
            {#each data.runs as run (run.id)}
              <Table.Row>
                <Table.Cell
                  class="text-muted-foreground text-[0.8125rem] tabular-nums"
                >
                  {new Date(run.createdAt).toLocaleString()}
                </Table.Cell>
                <Table.Cell>
                  <a
                    href={`/project/${run.projectId}`}
                    class="text-sm font-medium hover:underline"
                  >
                    {run.projectName}
                  </a>
                  {#if run.promptText}
                    <p class="text-muted-foreground text-xs">
                      {run.promptText}
                    </p>
                  {/if}
                </Table.Cell>
                <Table.Cell class="text-muted-foreground font-mono text-xs">
                  {run.model}
                </Table.Cell>
                <Table.Cell>
                  <Badge
                    variant={run.status === "succeeded"
                      ? "success"
                      : run.status === "failed"
                        ? "error"
                        : "info"}
                    size="sm"
                  >
                    {run.status}
                  </Badge>
                </Table.Cell>
                <Table.Cell
                  class="text-muted-foreground text-right text-[0.8125rem] tabular-nums"
                >
                  {run.durationMs !== null ? `${run.durationMs}ms` : "—"}
                </Table.Cell>
              </Table.Row>
            {/each}
          {/if}
        </Table.Body>
      </Table.Root>
    </Frame.Panel>
  </Frame.Root>
</div>
