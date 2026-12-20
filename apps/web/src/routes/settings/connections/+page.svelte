<script lang="ts">
  import { page } from "$app/state";

  import { authClient } from "#lib/auth-client.ts";
  import Button from "#lib/components/ui/button.svelte";

  import type { PageData } from "./$types";

  import settingsStyles from "#lib/components/settings/settings.module.css";

  let { data }: { data: PageData } = $props();

  let busyProvider = $state<string | null>(null);
  let statusError = $state("");

  const urlError = $derived(page.url.searchParams.get("error"));

  const providers = [
    {
      id: "github",
      label: "GitHub",
      description: "Sign-in and Git repositories",
    },
    {
      id: "gitlab",
      label: "GitLab",
      description: "Sign-in and Git repositories",
    },
    { id: "google", label: "Google", description: "Sign-in" },
    { id: "microsoft", label: "Microsoft", description: "Sign-in" },
  ] as const;

  const connectedByProvider = $derived(
    new Map(data.accounts.map((a) => [a.providerId, a])),
  );

  async function connectProvider(provider: string) {
    busyProvider = provider;
    statusError = "";
    try {
      const res = await authClient.linkSocial({
        provider: provider as "github" | "gitlab" | "google" | "microsoft",
        callbackURL: "/settings/connections",
      });
      if (res.error) {
        statusError = res.error.message || `Could not connect ${provider}.`;
      }
    } catch {
      statusError = `Could not connect ${provider}.`;
    } finally {
      busyProvider = null;
    }
  }

  async function disconnectProvider(provider: string, accountId: string) {
    busyProvider = provider;
    statusError = "";
    try {
      const res = await authClient.unlinkAccount({ accountId });
      if (res.error) {
        statusError = res.error.message || `Could not disconnect ${provider}.`;
      } else {
        window.location.reload();
      }
    } catch {
      statusError = `Could not disconnect ${provider}.`;
    } finally {
      busyProvider = null;
    }
  }
</script>

<svelte:head><title>Connections | Texfolia</title></svelte:head>

<div class={settingsStyles.page}>
  <header class={settingsStyles.header}>
    <h1 class="text-xl font-semibold tracking-tight">Connected accounts</h1>
    <p class="text-muted-foreground text-xs">
      OAuth providers, Git hosts, and MCP clients linked to your account.
    </p>
  </header>

  <div class={settingsStyles.stack}>
    {#if urlError || statusError}
      <p role="alert" class="text-destructive text-xs">
        {statusError || `Connection error: ${urlError}`}
      </p>
    {/if}

    <section class={settingsStyles.group}>
      <h2>Sign-in &amp; Git providers</h2>
      <div class={settingsStyles.items}>
        {#each providers as p (p.id)}
          {const existing = $derived(connectedByProvider.get(p.id))}
          <div class={settingsStyles.item}>
            <div>
              <p class="font-medium">{p.label}</p>
              <p class="text-muted-foreground text-xs">
                {#if existing}
                  Connected {new Date(existing.createdAt).toLocaleDateString()}
                {:else}
                  {p.description}
                {/if}
              </p>
            </div>
            {#if existing}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyProvider === p.id}
                onclick={() => disconnectProvider(p.id, existing.id)}
              >
                Disconnect
              </Button>
            {:else}
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Connect {p.label}"
                disabled={busyProvider === p.id}
                onclick={() => connectProvider(p.id)}
              >
                Connect
              </Button>
            {/if}
          </div>
        {/each}
      </div>
    </section>

    <section class={settingsStyles.group}>
      <h2>MCP &amp; OAuth clients</h2>
      <div class={settingsStyles.items}>
        {#if data.mcpClients.length === 0}
          <p class="text-muted-foreground px-4 py-6 text-center text-xs">
            No apps connected.
          </p>
        {:else}
          {#each data.mcpClients as client (client.id)}
            <div class={settingsStyles.item}>
              <div>
                <p class="font-medium">{client.name}</p>
                <p class="text-muted-foreground font-mono text-[11px]">
                  {client.scopes || "mcp:read"}
                </p>
              </div>
              <form method="POST" action="?/revokeClient">
                <input type="hidden" name="clientId" value={client.clientId} />
                <Button type="submit" variant="destructive" size="xs">
                  Revoke
                </Button>
              </form>
            </div>
          {/each}
        {/if}
      </div>
    </section>
  </div>
</div>
