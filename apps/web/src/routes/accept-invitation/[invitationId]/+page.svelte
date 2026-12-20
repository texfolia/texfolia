<script lang="ts">
  import { authClient } from "#lib/auth-client.ts";
  import Button from "#lib/components/ui/button.svelte";

  import type { PageData } from "./$types";

  let { data }: { data: PageData } = $props();
  let busy = $state(false);
  let error = $state("");

  async function accept() {
    busy = true;
    error = "";
    const res = await authClient.organization.acceptInvitation({
      invitationId: data.invitationId,
    });
    if (res.error) {
      error = res.error.message || "Could not accept invitation.";
      busy = false;
      return;
    }
    window.location.assign("/projects");
  }
</script>

<svelte:head>
  <title>Accept invitation | Texfolia</title>
</svelte:head>

<div class="bg-background flex min-h-screen items-center justify-center p-4">
  <div class="border-border w-full max-w-sm space-y-4 rounded-xl border p-6">
    <h1 class="text-lg font-semibold">Organization invitation</h1>
    <p class="text-muted-foreground text-sm">
      Accept this invitation to collaborate with your team on Texfolia.
    </p>
    {#if error}
      <p class="bg-destructive/10 text-destructive rounded p-2 text-xs">
        {error}
      </p>
    {/if}
    <Button
      type="button"
      variant="default"
      onclick={accept}
      disabled={busy}
      class="w-full"
    >
      {busy ? "Joining..." : "Accept invitation"}
    </Button>
  </div>
</div>
