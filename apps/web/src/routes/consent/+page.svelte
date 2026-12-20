<script lang="ts">
  import Button from "#lib/components/ui/button.svelte";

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

<svelte:head><title>Authorize application | Texfolia</title></svelte:head>

<div class="bg-background flex min-h-screen items-center justify-center p-4">
  <div class="border-border w-full max-w-sm space-y-4 rounded-xl border p-6">
    <h1 class="text-lg font-semibold">Authorize {data.clientName}</h1>
    <p class="text-muted-foreground text-xs">
      This application is requesting access to your Texfolia account with
      scopes:
      <code class="bg-chrome-panel rounded px-1 py-0.5">{data.scope}</code>
    </p>
    {#if error}
      <p class="text-destructive text-xs">{error}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <Button
        variant="outline"
        type="button"
        onclick={() => respond(false)}
        disabled={busy}>Deny</Button
      >
      <Button
        type="button"
        variant="default"
        onclick={() => respond(true)}
        disabled={busy}
      >
        Allow
      </Button>
    </div>
  </div>
</div>
