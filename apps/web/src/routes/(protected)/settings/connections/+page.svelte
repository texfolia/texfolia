<script lang="ts">
  import { page } from "$app/state";

  import { authClient } from "#lib/auth-client.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Frame from "#lib/components/ui/frame/index.ts";

  import type { PageData } from "./$types";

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
        scopes:
          provider === "github"
            ? ["repo"]
            : provider === "gitlab"
              ? ["read_repository", "write_repository"]
              : undefined,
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

<div class="flex flex-col gap-6">
  <header class="flex flex-col gap-1">
    <h1 class="text-xl font-semibold tracking-tight">Connected accounts</h1>
    <p class="text-muted-foreground text-[0.8125rem]">
      OAuth providers, Git hosts, and MCP clients linked to your account.
    </p>
  </header>

  <div class="flex flex-col gap-5">
    {#if urlError || statusError}
      <Alert.Root variant="error">
        <Alert.Description>
          {statusError || `Connection error: ${urlError}`}
        </Alert.Description>
      </Alert.Root>
    {/if}

    <Frame.Root>
      <Frame.Header>
        <Frame.Title>Sign-in &amp; Git providers</Frame.Title>
      </Frame.Header>
      <Frame.Panel flush>
        <div class="divide-border divide-y">
          {#each providers as p (p.id)}
            {const existing = $derived(connectedByProvider.get(p.id))}
            <div
              class="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
            >
              <div class="flex min-w-0 flex-col gap-0.5">
                <span class="text-sm font-medium">{p.label}</span>
                <span class="text-muted-foreground text-xs">
                  {#if existing}
                    Connected {new Date(
                      existing.createdAt,
                    ).toLocaleDateString()}
                  {:else}
                    {p.description}
                  {/if}
                </span>
              </div>
              {#if existing}
                <Button
                  variant="outline"
                  size="sm"
                  loading={busyProvider === p.id}
                  onclick={() => disconnectProvider(p.id, existing.id)}
                >
                  Disconnect
                </Button>
              {:else}
                <Button
                  variant="outline"
                  size="sm"
                  aria-label="Connect {p.label}"
                  loading={busyProvider === p.id}
                  onclick={() => connectProvider(p.id)}
                >
                  Connect
                </Button>
              {/if}
            </div>
          {/each}
        </div>
      </Frame.Panel>
    </Frame.Root>

    <Frame.Root>
      <Frame.Header>
        <Frame.Title>MCP &amp; OAuth clients</Frame.Title>
      </Frame.Header>
      <Frame.Panel flush>
        {#if data.mcpClients.length === 0}
          <p class="text-muted-foreground p-6 text-center text-[0.8125rem]">
            No apps connected.
          </p>
        {:else}
          <div class="divide-border divide-y">
            {#each data.mcpClients as client (client.id)}
              <div
                class="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
              >
                <div class="flex min-w-0 flex-col gap-0.5">
                  <span class="text-sm font-medium">{client.name}</span>
                  <span class="text-muted-foreground font-mono text-xs">
                    {client.scopes || "mcp:read"}
                  </span>
                </div>
                <form method="POST" action="?/revokeClient">
                  <input
                    type="hidden"
                    name="clientId"
                    value={client.clientId}
                  />
                  <Button type="submit" variant="destructive-outline" size="xs">
                    Revoke
                  </Button>
                </form>
              </div>
            {/each}
          </div>
        {/if}
      </Frame.Panel>
    </Frame.Root>
  </div>
</div>
