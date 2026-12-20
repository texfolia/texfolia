<script lang="ts">
  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>AI Runs | Texfolia</title></svelte:head>

<div class="max-w-3xl space-y-6">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <div class="text-muted-foreground flex items-center gap-2 text-xs">
        <a href="/settings/usage" class="hover:text-foreground">Usage</a>
        <span>/</span>
        <span class="text-foreground">AI runs</span>
      </div>
      <h1 class="mt-1 text-lg font-semibold">AI assistant runs</h1>
      <p class="text-muted-foreground text-xs">
        Inspect individual model runs, durations, and statuses.
      </p>
    </div>

    <div class="flex items-center gap-2 text-xs">
      {#each ["all", "succeeded", "failed", "running"] as const as st (st)}
        <a
          href={st === "all"
            ? "/settings/usage/runs"
            : `/settings/usage/runs?status=${st}`}
          class="rounded px-2.5 py-1 capitalize {data.statusFilter === st
            ? 'bg-accent text-accent-foreground font-medium'
            : 'text-muted-foreground hover:bg-hover'}"
        >
          {st}
        </a>
      {/each}
      <a
        href="/api/usage/runs/export"
        class="border-border hover:bg-hover rounded border px-3 py-1"
      >
        Export CSV
      </a>
    </div>
  </div>

  <div class="border-border overflow-hidden rounded-lg border">
    <table class="w-full text-left text-xs">
      <thead
        class="border-border bg-chrome-panel text-muted-foreground border-b"
      >
        <tr>
          <th class="px-3 py-2 font-medium">When</th>
          <th class="px-3 py-2 font-medium">Project</th>
          <th class="px-3 py-2 font-medium">Model</th>
          <th class="px-3 py-2 font-medium">Status</th>
          <th class="px-3 py-2 text-right font-medium">Duration</th>
        </tr>
      </thead>
      <tbody class="divide-border divide-y">
        {#if data.runs.length === 0}
          <tr>
            <td colspan="5" class="text-muted-foreground px-3 py-6 text-center">
              No AI runs in this period.
            </td>
          </tr>
        {:else}
          {#each data.runs as run (run.id)}
            <tr class="hover:bg-hover">
              <td class="text-muted-foreground px-3 py-2 tabular-nums">
                {new Date(run.createdAt).toLocaleString()}
              </td>
              <td class="px-3 py-2">
                <a
                  href={`/project/${run.projectId}`}
                  class="font-medium hover:underline"
                >
                  {run.projectName}
                </a>
                {#if run.promptText}
                  <p
                    class="text-muted-foreground max-w-xs truncate text-[11px]"
                  >
                    {run.promptText}
                  </p>
                {/if}
              </td>
              <td class="text-muted-foreground px-3 py-2 font-mono text-[11px]"
                >{run.model}</td
              >
              <td class="px-3 py-2 capitalize">{run.status}</td>
              <td
                class="text-muted-foreground px-3 py-2 text-right tabular-nums"
              >
                {run.durationMs !== null ? `${run.durationMs}ms` : "—"}
              </td>
            </tr>
          {/each}
        {/if}
      </tbody>
    </table>
  </div>
</div>
