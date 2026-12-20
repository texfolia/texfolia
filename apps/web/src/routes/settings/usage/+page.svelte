<script lang="ts">
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import { Input } from "@ui-sdk/svelte/input";

  import Button from "#lib/components/ui/button.svelte";

  import type { ActionData, PageData } from "./$types";
  let { data, form }: { data: PageData; form: ActionData } = $props();
  let monthlyCap = $derived(data.monthlyCapDisplay);
</script>

<svelte:head><title>Usage | Texfolia</title></svelte:head>

<div class="max-w-2xl space-y-6">
  <div class="flex items-center justify-between">
    <div>
      <h1 class="text-lg font-semibold">Usage</h1>
      <p class="text-muted-foreground text-xs">
        Recent compile, storage, and AI activity.
      </p>
    </div>
    <div class="flex items-center gap-2">
      <a
        href="/settings/usage/runs"
        class="border-border hover:bg-hover rounded border px-3 py-1.5 text-xs"
      >
        AI runs
      </a>
      <a
        href="/api/usage/export"
        class="border-border hover:bg-hover rounded border px-3 py-1.5 text-xs"
      >
        Export CSV
      </a>
    </div>
  </div>

  <form
    method="POST"
    action="?/saveCap"
    class="border-border bg-muted/50 space-y-3 rounded-lg border p-4 text-xs"
  >
    <div class="flex items-end gap-2">
      <Field class="flex-1">
        <FieldLabel>Monthly cap (USD)</FieldLabel>
        <Input name="monthlyCap" bind:value={monthlyCap} placeholder="$25.00" />
      </Field>
      <Button type="submit" size="sm">Save cap</Button>
    </div>
    {#if form && "error" in form && form.error}
      <p role="alert" class="text-destructive text-xs">{form.error}</p>
    {/if}
    {#if form && "saved" in form && form.saved}
      <p role="status" class="text-success text-xs">Usage settings saved.</p>
    {/if}
  </form>

  <div class="border-border overflow-hidden rounded-lg border">
    <table class="w-full text-left text-xs">
      <thead
        class="border-border bg-chrome-panel text-muted-foreground border-b"
      >
        <tr>
          <th class="px-3 py-2 font-medium">Date</th>
          <th class="px-3 py-2 font-medium">Kind</th>
          <th class="px-3 py-2 font-medium">Meter</th>
          <th class="px-3 py-2 text-right font-medium">Amount</th>
        </tr>
      </thead>
      <tbody class="divide-border divide-y">
        {#if data.entries.length === 0}
          <tr>
            <td colspan="4" class="text-muted-foreground px-3 py-6 text-center">
              No usage recorded yet.
            </td>
          </tr>
        {:else}
          {#each data.entries as entry (entry.id)}
            <tr>
              <td class="text-muted-foreground px-3 py-2 tabular-nums">
                {new Date(entry.createdAt).toLocaleString()}
              </td>
              <td class="px-3 py-2 capitalize">{entry.kind}</td>
              <td class="px-3 py-2 capitalize">{entry.meter ?? "—"}</td>
              <td class="px-3 py-2 text-right tabular-nums"
                >${entry.amountUsd}</td
              >
            </tr>
          {/each}
        {/if}
      </tbody>
    </table>
  </div>
</div>
