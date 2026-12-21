<script lang="ts">
  import { enhance } from "$app/forms";
  import { Check, Copy } from "@lucide/svelte";

  import * as AlertDialog from "#lib/components/ui/alert-dialog/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import * as Frame from "#lib/components/ui/frame/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";

  import type { ActionData, PageData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let copied = $state(false);
  let dismissedKey = $state(false);
  let pendingRevoke = $state<{ id: string; name: string } | null>(null);

  const createdKey = $derived(
    !dismissedKey && form && "createdKey" in form && form.createdKey
      ? String(form.createdKey)
      : null,
  );

  async function copyKey(key: string) {
    try {
      await navigator.clipboard.writeText(key);
      copied = true;
      setTimeout(() => {
        copied = false;
      }, 2000);
    } catch {}
  }
</script>

<svelte:head><title>Compile API keys | Texfolia</title></svelte:head>

<div class="flex flex-col gap-6">
  <header class="flex flex-col gap-1">
    <h1 class="text-xl font-semibold tracking-tight">Compile API keys</h1>
    <p class="text-muted-foreground text-[0.8125rem]">
      Authenticate requests to <code>POST /api/v1/compile</code> with a Bearer token.
    </p>
  </header>

  <div class="flex flex-col gap-5">
    {#if form && "error" in form && form.error}
      <Alert.Root variant="error">
        <Alert.Description>{String(form.error)}</Alert.Description>
      </Alert.Root>
    {/if}
    {#if form && "revoked" in form && form.revoked}
      <Alert.Root variant="success">
        <Alert.Description>Compile key revoked.</Alert.Description>
      </Alert.Root>
    {/if}

    <Frame.Root>
      <Frame.Header>
        <Frame.Title>Create key</Frame.Title>
      </Frame.Header>
      <Frame.Panel>
        <form
          method="POST"
          action="?/create"
          {@attach (element) => {
            const { destroy } = enhance(element, () => {
              dismissedKey = false;
            });
            return destroy;
          }}
          class="flex flex-wrap items-end gap-2"
        >
          <Field.Root class="min-w-48 flex-1">
            <Field.Label>Key name</Field.Label>
            <Input
              name="name"
              placeholder="CI build key"
              maxlength={80}
              required
            />
          </Field.Root>
          <Button type="submit" size="sm">Create key</Button>
        </form>
      </Frame.Panel>
    </Frame.Root>

    {#if createdKey}
      <Alert.Root variant="success">
        <Alert.Title>
          Copy this key now. Texfolia shows it only once.
        </Alert.Title>
        <Alert.Description>
          <div class="mt-2 flex flex-col gap-3">
            <Input
              readonly
              aria-label="Copy this key now. Texfolia shows it only once."
              value={createdKey}
              size="sm"
            />
            <div class="flex flex-wrap items-center gap-2">
              <Button
                size="xs"
                variant="outline"
                onclick={() => copyKey(createdKey)}
              >
                {#if copied}
                  <Check aria-hidden="true" />
                  <span>Copied</span>
                {:else}
                  <Copy aria-hidden="true" />
                  <span>Copy key</span>
                {/if}
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onclick={() => {
                  dismissedKey = true;
                }}
              >
                Dismiss
              </Button>
            </div>
          </div>
        </Alert.Description>
      </Alert.Root>
    {/if}

    <Frame.Root>
      <Frame.Header>
        <Frame.Title>Active keys</Frame.Title>
      </Frame.Header>
      <Frame.Panel flush>
        {#if data.keys.length === 0}
          <p class="text-muted-foreground p-6 text-center text-[0.8125rem]">
            No compile keys.
          </p>
        {:else}
          <div class="divide-border divide-y">
            {#each data.keys as key (key.id)}
              <div
                class="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
              >
                <div class="flex min-w-0 flex-col gap-0.5">
                  <span class="text-sm font-medium">{key.name}</span>
                  <span class="text-muted-foreground font-mono text-xs">
                    {key.start}…
                  </span>
                </div>
                <Button
                  variant="destructive-outline"
                  size="xs"
                  aria-label="Revoke {key.name}"
                  onclick={() => {
                    pendingRevoke = { id: key.id, name: key.name };
                  }}
                >
                  Revoke
                </Button>
              </div>
            {/each}
          </div>
        {/if}
      </Frame.Panel>
    </Frame.Root>
  </div>
</div>

<AlertDialog.Root
  open={Boolean(pendingRevoke)}
  onOpenChange={(open) => {
    if (!open) pendingRevoke = null;
  }}
>
  <AlertDialog.Backdrop />
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Revoke {pendingRevoke?.name ?? ""}?</AlertDialog.Title>
      <AlertDialog.Description>
        Requests using this key will immediately fail with 401 Unauthorized.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Close>
        {#snippet render({ props })}
          <Button {...props} variant="outline" size="sm">Cancel</Button>
        {/snippet}
      </AlertDialog.Close>
      <form method="POST" action="?/revoke">
        <input type="hidden" name="id" value={pendingRevoke?.id ?? ""} />
        <Button type="submit" variant="destructive" size="sm">Revoke key</Button
        >
      </form>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
