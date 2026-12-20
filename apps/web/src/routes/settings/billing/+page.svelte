<script lang="ts">
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import { Input } from "@ui-sdk/svelte/input";
  import { Separator } from "@ui-sdk/svelte/separator";
  import { Switch, SwitchThumb } from "@ui-sdk/svelte/switch";

  import Button from "#lib/components/ui/button.svelte";

  import type { ActionData, PageData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();
  let saveCard = $state(true);
  let autoRefillEnabled = $state(false);
  $effect(() => {
    autoRefillEnabled = data.autoRefill.enabled;
  });
</script>

<svelte:head><title>Billing | Texfolia</title></svelte:head>

<div class="max-w-2xl space-y-6">
  <div class="flex flex-wrap items-center justify-between gap-3">
    <div>
      <h1 class="text-lg font-semibold">Billing</h1>
      {#if data.activeOrgName}
        <h2 class="text-sm font-medium">{data.activeOrgName}</h2>
      {/if}
      <p class="text-muted-foreground text-xs">
        Manage {data.isOrg
          ? "organization Team seats"
          : "personal Pro subscription"}, customer portal, prepaid credits, and
        auto-refill.
      </p>
    </div>

    {#if data.adminOrgs.length > 0}
      <nav
        aria-label="Billing scope"
        class="border-border flex items-center gap-1 rounded-md border p-0.5 text-xs"
      >
        <a
          href="/settings/billing"
          class="rounded px-2.5 py-1 {!data.isOrg
            ? 'bg-accent text-accent-foreground font-medium'
            : 'text-muted-foreground hover:text-foreground'}"
        >
          Personal
        </a>
        {#each data.adminOrgs as org (org.id)}
          <a
            href={`/settings/billing?organizationId=${encodeURIComponent(org.id)}`}
            class="rounded px-2.5 py-1 {data.scopeId === org.id
              ? 'bg-accent text-accent-foreground font-medium'
              : 'text-muted-foreground hover:text-foreground'}"
          >
            {org.name}
          </a>
        {/each}
      </nav>
    {/if}
  </div>

  <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
    <div class="border-border rounded-lg border p-4">
      <p class="text-muted-foreground text-xs">Current plan</p>
      <p class="mt-1 text-xl font-semibold capitalize">{data.plan}</p>
      <p class="text-muted-foreground mt-0.5 text-xs">
        Status: {data.status}{#if data.cancelAtPeriodEnd}
          (cancels at period end){/if}
      </p>
    </div>
    <div class="border-border rounded-lg border p-4">
      <p class="text-muted-foreground text-xs">
        {data.isOrg ? "Team seats" : "Seats"}
      </p>
      <p class="mt-1 text-xl font-semibold tabular-nums">{data.seats}</p>
      <p class="text-muted-foreground mt-0.5 text-xs">
        {#if data.isOrg}
          {data.orgMembers} org {data.orgMembers === 1 ? "member" : "members"}
        {:else}
          Personal account
        {/if}
      </p>
    </div>
    <div class="border-border rounded-lg border p-4">
      <p class="text-muted-foreground text-xs">Prepaid balance</p>
      <p class="mt-1 text-xl font-semibold tabular-nums">${data.balanceUsd}</p>
      <p class="text-muted-foreground mt-0.5 text-xs">
        Overage compiles &amp; AI
      </p>
    </div>
  </div>

  {#if form && "error" in form && form.error}
    <p
      role="alert"
      class="bg-destructive/10 text-destructive rounded p-2.5 text-xs"
    >
      {form.error}
    </p>
  {/if}
  {#if form && "autoRefillSaved" in form && form.autoRefillSaved}
    <p class="bg-success/10 text-success rounded p-2.5 text-xs">
      Auto-refill settings saved.
    </p>
  {/if}

  <section class="border-border space-y-3 rounded-lg border p-4 text-xs">
    <h2 class="text-sm font-semibold">Subscription &amp; Customer Portal</h2>
    <div class="flex flex-wrap items-center gap-2">
      <form method="POST" action="?/checkout">
        {#if data.isOrg}
          <input type="hidden" name="organizationId" value={data.scopeId} />
        {/if}
        <Button type="submit" variant="default">
          {data.isOrg ? "Choose Team" : "Choose Pro"}
        </Button>
      </form>
      <a
        href="/pricing"
        class="border-border hover:bg-hover rounded border px-3 py-1.5 text-xs font-medium"
      >
        Compare plans
      </a>

      {#if data.stripeCustomerId}
        <form method="POST" action="?/portal">
          {#if data.isOrg}
            <input type="hidden" name="organizationId" value={data.scopeId} />
          {/if}
          <Button variant="outline" type="submit"
            >Open Stripe Billing Portal</Button
          >
        </form>
      {/if}

      {#if data.isOrg && data.plan === "team"}
        <form method="POST" action="?/syncSeats">
          <input type="hidden" name="organizationId" value={data.scopeId} />
          <Button variant="outline" type="submit">Sync Team seats</Button>
        </form>
      {/if}
    </div>
    {#if !data.stripeEnabled}
      <p class="text-muted-foreground">
        Set <code>STRIPE_SECRET_KEY</code>, <code>STRIPE_PRO_PRICE_ID</code>,
        and <code>STRIPE_TEAM_PRICE_ID</code> to open live Stripe Checkout and Billing
        Portal sessions.
      </p>
    {/if}
  </section>

  <Separator />

  <section class="grid grid-cols-1 gap-4 md:grid-cols-2">
    <form
      method="POST"
      action="?/topUp"
      class="border-border space-y-3 rounded-lg border p-4 text-xs"
    >
      {#if data.isOrg}
        <input type="hidden" name="organizationId" value={data.scopeId} />
      {/if}
      <h2 class="text-sm font-semibold">Add prepaid credit</h2>
      <Field>
        <FieldLabel>Amount (USD)</FieldLabel>
        <Input
          name="amountUsd"
          type="number"
          min="5"
          max="5000"
          step="1"
          defaultValue="20"
          required
        />
      </Field>
      <label
        data-slot="label"
        class="text-muted-foreground flex items-center justify-between"
      >
        <span>Save card for auto-refill</span>
        <Switch
          name="savePaymentMethod"
          value="on"
          bind:checked={saveCard}
          aria-label="Save card for auto-refill"
        >
          <SwitchThumb />
        </Switch>
      </label>
      <Button type="submit" variant="default">Buy credit</Button>
    </form>

    <form
      method="POST"
      action="?/saveAutoRefill"
      class="border-border space-y-3 rounded-lg border p-4 text-xs"
    >
      {#if data.isOrg}
        <input type="hidden" name="organizationId" value={data.scopeId} />
      {/if}
      <h2 class="text-sm font-semibold">Auto-refill</h2>
      {#if data.autoRefill.lastError}
        <p class="bg-destructive/10 text-destructive rounded p-2">
          {data.autoRefill.lastError}
        </p>
      {/if}
      <label data-slot="label" class="flex items-center justify-between">
        <span>Enable automatic top-ups</span>
        <Switch
          name="enabled"
          value="on"
          bind:checked={autoRefillEnabled}
          aria-label="Enable automatic top-ups"
        >
          <SwitchThumb />
        </Switch>
      </label>
      <div class="grid grid-cols-2 gap-2">
        <Field>
          <FieldLabel>When below ($)</FieldLabel>
          <Input
            name="thresholdUsd"
            type="number"
            min="1"
            defaultValue={String(
              Math.round(data.autoRefill.thresholdCents / 100),
            )}
          />
        </Field>
        <Field>
          <FieldLabel>Refill ($)</FieldLabel>
          <Input
            name="amountUsd"
            type="number"
            min="5"
            defaultValue={String(Math.round(data.autoRefill.amountCents / 100))}
          />
        </Field>
      </div>
      <Button variant="outline" type="submit">Save auto-refill</Button>
    </form>
  </section>
</div>
