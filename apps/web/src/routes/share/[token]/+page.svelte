<script lang="ts">
  import { Link2Off } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Empty from "#lib/components/ui/empty/index.ts";
</script>

<svelte:head>
  <title>Link unavailable | Texfolia</title>
</svelte:head>

<main
  class="bg-background text-foreground flex min-h-dvh items-center justify-center p-6"
>
  <div class="w-full max-w-md">
    <Empty.Root>
      <Empty.Media>
        <Link2Off aria-hidden="true" />
      </Empty.Media>
      <Empty.Header>
        <Empty.Title>This link no longer works</Empty.Title>
        <Empty.Description>
          This share link is invalid or has been revoked by the project owner.
        </Empty.Description>
      </Empty.Header>
      <Empty.Content>
        <Button href="/" size="sm">Go home</Button>
      </Empty.Content>
    </Empty.Root>
  </div>
</main>
