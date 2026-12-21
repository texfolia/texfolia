<script lang="ts">
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import * as Frame from "#lib/components/ui/frame/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";

  import type { ActionData, PageData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let monthlyCap = $state("");
  $effect(() => {
    monthlyCap = data.monthlyCapDisplay;
  });
</script>

<svelte:head><title>Usage | Texfolia</title></svelte:head>

<div class="flex flex-col gap-6">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="flex flex-col gap-1">
      <h1 class="text-xl font-semibold tracking-tight">Usage</h1>
      <p class="text-muted-foreground text-[0.8125rem]">
        Recent compile, storage, and AI activity.
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <Button href="/settings/usage/runs" variant="outline" size="sm">
        AI runs
      </Button>
      <Button href="/api/usage/export" variant="outline" size="sm">
        Export CSV
      </Button>
    </div>
  </header>

  <Frame.Root>
    <Frame.Header>
      <Frame.Title>Spending limit</Frame.Title>
    </Frame.Header>
    <Frame.Panel>
      <form method="POST" action="?/saveCap" class="flex flex-col gap-3.5">
        <div class="flex flex-wrap items-end gap-2">
          <Field.Root class="min-w-48 flex-1">
            <Field.Label>Monthly cap (USD)</Field.Label>
            <Input
              name="monthlyCap"
              bind:value={monthlyCap}
              placeholder="$25.00"
            />
          </Field.Root>
          <Button type="submit" size="sm">Save cap</Button>
        </div>
        {#if form && "error" in form && form.error}
          <Alert.Root variant="error">
            <Alert.Description>{String(form.error)}</Alert.Description>
          </Alert.Root>
        {/if}
        {#if form && "saved" in form && form.saved}
          <Alert.Root variant="success">
            <Alert.Description>Usage settings saved.</Alert.Description>
          </Alert.Root>
        {/if}
      </form>
    </Frame.Panel>
  </Frame.Root>

  <Frame.Root>
    <Frame.Header>
      <Frame.Title>Activity log</Frame.Title>
    </Frame.Header>
    <Frame.Panel flush>
      <Table.Root flush>
        <Table.Header>
          <Table.Row>
            <Table.Head>Date</Table.Head>
            <Table.Head>Kind</Table.Head>
            <Table.Head>Meter</Table.Head>
            <Table.Head class="text-right">Amount</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {#if data.entries.length === 0}
            <Table.Row>
              <Table.Cell
                colspan={4}
                class="text-muted-foreground p-6 text-center text-[0.8125rem]"
              >
                No usage recorded yet.
              </Table.Cell>
            </Table.Row>
          {:else}
            {#each data.entries as entry (entry.id)}
              <Table.Row>
                <Table.Cell
                  class="text-muted-foreground text-[0.8125rem] tabular-nums"
                >
                  {new Date(entry.createdAt).toLocaleString()}
                </Table.Cell>
                <Table.Cell class="capitalize">{entry.kind}</Table.Cell>
                <Table.Cell class="capitalize">
                  {entry.meter ?? "—"}
                </Table.Cell>
                <Table.Cell class="text-right tabular-nums">
                  ${entry.amountUsd}
                </Table.Cell>
              </Table.Row>
            {/each}
          {/if}
        </Table.Body>
      </Table.Root>
    </Frame.Panel>
  </Frame.Root>
</div>
