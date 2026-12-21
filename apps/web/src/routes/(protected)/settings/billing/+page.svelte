<script lang="ts">
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import * as Frame from "#lib/components/ui/frame/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";

  import type { ActionData, PageData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let saveCard = $state(true);
  let autoRefillEnabled = $state(false);
  $effect(() => {
    autoRefillEnabled = data.autoRefill.enabled;
  });
</script>

<svelte:head><title>Billing | Texfolia</title></svelte:head>

<div class="flex flex-col gap-6">
  <header class="flex flex-wrap items-start justify-between gap-3">
    <div class="flex flex-col gap-1">
      <h1 class="text-xl font-semibold tracking-tight">
        Billing{#if data.activeOrgName}
          — {data.activeOrgName}{/if}
      </h1>
      <p class="text-muted-foreground text-[0.8125rem]">
        Manage {data.isOrg
          ? "organization Team seats"
          : "personal Pro subscription"}, customer portal, prepaid credits, and
        auto-refill.
      </p>
    </div>

    {#if data.adminOrgs.length > 0}
      <nav
        aria-label="Billing scope"
        class="bg-muted inline-flex items-center gap-0.5 rounded-lg p-0.5"
      >
        <a
          href="/settings/billing"
          class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors {!data.isOrg
            ? 'bg-background text-foreground shadow-xs'
            : 'text-muted-foreground hover:text-foreground'}"
        >
          Personal
        </a>
        {#each data.adminOrgs as org (org.id)}
          <a
            href={`/settings/billing?organizationId=${encodeURIComponent(org.id)}`}
            class="rounded-md px-2.5 py-1 text-xs font-medium transition-colors {data.scopeId ===
            org.id
              ? 'bg-background text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground'}"
          >
            {org.name}
          </a>
        {/each}
      </nav>
    {/if}
  </header>

  <div class="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
    <div
      class="border-border bg-card flex flex-col gap-1 rounded-xl border p-4 shadow-xs"
    >
      <span class="text-muted-foreground text-xs">Current plan</span>
      <span class="text-[1.375rem] font-semibold tracking-tight capitalize">
        {data.plan}
      </span>
      <span class="text-muted-foreground text-xs">
        Status: {data.status}{#if data.cancelAtPeriodEnd}
          (cancels at period end){/if}
      </span>
    </div>
    <div
      class="border-border bg-card flex flex-col gap-1 rounded-xl border p-4 shadow-xs"
    >
      <span class="text-muted-foreground text-xs">
        {data.isOrg ? "Team seats" : "Seats"}
      </span>
      <span class="text-[1.375rem] font-semibold tracking-tight tabular-nums">
        {data.seats}
      </span>
      <span class="text-muted-foreground text-xs">
        {#if data.isOrg}
          {data.orgMembers} org {data.orgMembers === 1 ? "member" : "members"}
        {:else}
          Personal account
        {/if}
      </span>
    </div>
    <div
      class="border-border bg-card flex flex-col gap-1 rounded-xl border p-4 shadow-xs"
    >
      <span class="text-muted-foreground text-xs">Prepaid balance</span>
      <span class="text-[1.375rem] font-semibold tracking-tight tabular-nums">
        ${data.balanceUsd}
      </span>
      <span class="text-muted-foreground text-xs">
        Overage compiles &amp; AI
      </span>
    </div>
  </div>

  {#if form && "error" in form && form.error}
    <Alert.Root variant="error">
      <Alert.Description>{String(form.error)}</Alert.Description>
    </Alert.Root>
  {/if}
  {#if form && "autoRefillSaved" in form && form.autoRefillSaved}
    <Alert.Root variant="success">
      <Alert.Description>Auto-refill settings saved.</Alert.Description>
    </Alert.Root>
  {/if}

  <Frame.Root>
    <Frame.Header>
      <Frame.Title>Subscription &amp; Customer Portal</Frame.Title>
    </Frame.Header>
    <Frame.Panel>
      <div class="flex flex-col gap-3.5">
        <div class="flex flex-wrap items-center gap-2">
          <form method="POST" action="?/checkout">
            {#if data.isOrg}
              <input type="hidden" name="organizationId" value={data.scopeId} />
            {/if}
            <Button type="submit" size="sm">
              {data.isOrg ? "Choose Team" : "Choose Pro"}
            </Button>
          </form>

          <Button href="/pricing" variant="outline" size="sm">
            Compare plans
          </Button>

          {#if data.stripeCustomerId}
            <form method="POST" action="?/portal">
              {#if data.isOrg}
                <input
                  type="hidden"
                  name="organizationId"
                  value={data.scopeId}
                />
              {/if}
              <Button variant="outline" size="sm" type="submit">
                Open Stripe Billing Portal
              </Button>
            </form>
          {/if}

          {#if data.isOrg && data.plan === "team"}
            <form method="POST" action="?/syncSeats">
              <input type="hidden" name="organizationId" value={data.scopeId} />
              <Button variant="outline" size="sm" type="submit">
                Sync Team seats
              </Button>
            </form>
          {/if}
        </div>

        {#if !data.stripeEnabled}
          <p class="text-muted-foreground text-[0.8125rem]">
            Set <code>STRIPE_SECRET_KEY</code>,
            <code>STRIPE_PRO_PRICE_ID</code>, and
            <code>STRIPE_TEAM_PRICE_ID</code> to open live Stripe Checkout and Billing
            Portal sessions.
          </p>
        {/if}
      </div>
    </Frame.Panel>
  </Frame.Root>

  <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
    <Frame.Root>
      <Frame.Header>
        <Frame.Title>Add prepaid credit</Frame.Title>
      </Frame.Header>
      <Frame.Panel>
        <form method="POST" action="?/topUp" class="flex flex-col gap-3.5">
          {#if data.isOrg}
            <input type="hidden" name="organizationId" value={data.scopeId} />
          {/if}
          <Field.Root>
            <Field.Label>Amount (USD)</Field.Label>
            <Input
              name="amountUsd"
              type="number"
              min="5"
              max="5000"
              step="1"
              defaultValue="20"
              required
            />
          </Field.Root>
          <label
            class="flex cursor-pointer items-center justify-between gap-3 text-[0.8125rem]"
          >
            <span>Save card for auto-refill</span>
            <Switch
              name="savePaymentMethod"
              value="on"
              bind:checked={saveCard}
              aria-label="Save card for auto-refill"
            />
          </label>
          <div>
            <Button type="submit" size="sm">Buy credit</Button>
          </div>
        </form>
      </Frame.Panel>
    </Frame.Root>

    <Frame.Root>
      <Frame.Header>
        <Frame.Title>Auto-refill</Frame.Title>
      </Frame.Header>
      <Frame.Panel>
        <form
          method="POST"
          action="?/saveAutoRefill"
          class="flex flex-col gap-3.5"
        >
          {#if data.isOrg}
            <input type="hidden" name="organizationId" value={data.scopeId} />
          {/if}
          {#if data.autoRefill.lastError}
            <Alert.Root variant="error">
              <Alert.Description>{data.autoRefill.lastError}</Alert.Description>
            </Alert.Root>
          {/if}
          <label
            class="flex cursor-pointer items-center justify-between gap-3 text-[0.8125rem]"
          >
            <span>Enable automatic top-ups</span>
            <Switch
              name="enabled"
              value="on"
              bind:checked={autoRefillEnabled}
              aria-label="Enable automatic top-ups"
            />
          </label>
          <div class="grid grid-cols-2 gap-3">
            <Field.Root>
              <Field.Label>When below ($)</Field.Label>
              <Input
                name="thresholdUsd"
                type="number"
                min="1"
                defaultValue={String(
                  Math.round(data.autoRefill.thresholdCents / 100),
                )}
              />
            </Field.Root>
            <Field.Root>
              <Field.Label>Refill ($)</Field.Label>
              <Input
                name="amountUsd"
                type="number"
                min="5"
                defaultValue={String(
                  Math.round(data.autoRefill.amountCents / 100),
                )}
              />
            </Field.Root>
          </div>
          <div>
            <Button variant="outline" size="sm" type="submit">
              Save auto-refill
            </Button>
          </div>
        </form>
      </Frame.Panel>
    </Frame.Root>
  </div>
</div>
