<script lang="ts">
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import * as Frame from "#lib/components/ui/frame/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Table from "#lib/components/ui/table/index.ts";

  import type { ActionData, PageData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();
</script>

<svelte:head><title>Usage | Texfolia</title></svelte:head>

<div class="flex flex-col gap-6">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="flex flex-col gap-1">
      <h1 class="text-xl font-semibold tracking-tight">Usage</h1>
      <p class="text-muted-foreground text-[0.8125rem]">
        Storage above the included allowance is {data.storageRate} per GB-month, prorated
        by time stored.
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

  {#if data.organizations.length > 1}
    <form method="GET" class="flex items-end gap-2">
      <label class="grid gap-1">
        Organization
        <select
          name="organizationId"
          class="border-border bg-background rounded border p-2"
        >
          {#each data.organizations as org (org.id)}
            <option value={org.id} selected={org.id === data.organizationId}
              >{org.name}</option
            >
          {/each}
        </select>
      </label>
      <Button type="submit" size="sm" variant="outline">View usage</Button>
    </form>
  {/if}

  {#if data.canManage}
    <Frame.Root>
      <Frame.Header>
        <Frame.Title>Organization usage limits</Frame.Title>
      </Frame.Header>
      <Frame.Panel>
        <form
          method="POST"
          action="?/saveCap&organizationId={data.organizationId}"
          class="flex flex-col gap-3.5"
        >
          <input
            type="hidden"
            name="organizationId"
            value={data.organizationId}
          />
          <p class="text-muted-foreground text-sm">
            Leave a limit blank to remove the organization cap.
          </p>
          <div class="flex flex-wrap items-end gap-2">
            <Field.Root class="min-w-48 flex-1">
              <Field.Label>Monthly AI usage (USD)</Field.Label>
              <Input
                name="aiUsd"
                type="number"
                min="0"
                max="10000"
                step="0.01"
                value={data.aiUsd}
              />
            </Field.Root>
            <Field.Root class="min-w-48 flex-1">
              <Field.Label>Monthly compile time (seconds)</Field.Label>
              <Input
                name="compileSeconds"
                type="number"
                min="0"
                step="1"
                value={data.compileSeconds?.toString()}
              />
            </Field.Root>
            <Field.Root class="min-w-48 flex-1">
              <Field.Label>Storage usage (bytes)</Field.Label>
              <Input
                name="storageBytes"
                type="number"
                min="0"
                step="1"
                value={data.storageBytes?.toString()}
              />
            </Field.Root>
            <Button type="submit" size="sm">Save limits</Button>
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
  {/if}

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
