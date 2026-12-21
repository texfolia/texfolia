<script lang="ts">
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Card from "#lib/components/ui/card/index.ts";

  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  let busy = $state(false);
  let error = $state("");

  async function respond(accept: boolean) {
    busy = true;
    error = "";
    const res = await fetch("/api/auth/oauth2/consent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accept, consent_code: data.consentCode }),
    });
    if (!res.ok) {
      error = "Could not complete authorization.";
      busy = false;
      return;
    }
    const payload = (await res.json().catch(() => ({}))) as {
      redirectURI?: string;
    };
    window.location.assign(payload.redirectURI || "/projects");
  }
</script>

<svelte:head>
  <title>Authorize application | Texfolia</title>
</svelte:head>

<main
  class="bg-background text-foreground flex min-h-dvh items-center justify-center p-6"
>
  <div class="w-full max-w-sm">
    <Card.Root>
      <Card.Header>
        <div class="flex flex-col gap-1">
          <Card.Title>Authorize {data.clientName}</Card.Title>
          <Card.Description>
            This application is requesting access to your Texfolia account.
          </Card.Description>
        </div>
      </Card.Header>

      <Card.Content>
        <div class="flex flex-col gap-3.5">
          <p class="text-muted-foreground text-xs">
            Requested scopes:
            <code
              class="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono"
            >
              {data.scope}
            </code>
          </p>
          {#if error}
            <Alert.Root variant="error">
              <Alert.Description>{error}</Alert.Description>
            </Alert.Root>
          {/if}
        </div>
      </Card.Content>

      <Card.Footer>
        <div class="flex w-full justify-end gap-2">
          <Button
            variant="outline"
            size="sm"
            onclick={() => respond(false)}
            disabled={busy}
          >
            Deny
          </Button>
          <Button size="sm" loading={busy} onclick={() => respond(true)}>
            Allow
          </Button>
        </div>
      </Card.Footer>
    </Card.Root>
  </div>
</main>
