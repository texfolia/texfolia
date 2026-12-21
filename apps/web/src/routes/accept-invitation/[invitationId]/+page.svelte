<script lang="ts">
  import { authClient } from "#lib/auth-client.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Card from "#lib/components/ui/card/index.ts";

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

<main
  class="bg-background text-foreground flex min-h-dvh items-center justify-center p-6"
>
  <div class="w-full max-w-sm">
    <Card.Root>
      <Card.Header>
        <div class="flex flex-col gap-1">
          <Card.Title>Organization invitation</Card.Title>
          <Card.Description>
            Accept this invitation to collaborate with your team on Texfolia.
          </Card.Description>
        </div>
      </Card.Header>
      <Card.Content>
        <div class="flex flex-col gap-3.5">
          {#if error}
            <Alert.Root variant="error">
              <Alert.Description>{error}</Alert.Description>
            </Alert.Root>
          {/if}
          <Button size="lg" loading={busy} onclick={accept} class="w-full">
            Accept invitation
          </Button>
        </div>
      </Card.Content>
    </Card.Root>
  </div>
</main>
