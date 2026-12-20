<script lang="ts">
  import { enhance } from "$app/forms";
  import { Check, Copy } from "@lucide/svelte";
  import {
    AlertDialog,
    AlertDialogBackdrop,
    AlertDialogClose,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
  } from "@ui-sdk/svelte/alert-dialog";
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import { Input } from "@ui-sdk/svelte/input";

  import Button from "#lib/components/ui/button.svelte";

  import type { ActionData, PageData } from "./$types";

  import settingsStyles from "#lib/components/settings/settings.module.css";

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
    } catch {
      // ignore
    }
  }
</script>

<svelte:head><title>Compile API keys | Texfolia</title></svelte:head>

<div class={settingsStyles.page}>
  <header class={settingsStyles.header}>
    <h1 class="text-xl font-semibold tracking-tight">Compile API keys</h1>
    <p class="text-muted-foreground text-xs">
      Authenticate requests to <code>POST /api/v1/compile</code> with a Bearer token.
    </p>
  </header>

  <div class={settingsStyles.stack}>
    {#if form && "error" in form && form.error}
      <p role="alert" class="text-destructive text-sm">{form.error}</p>
    {/if}
    {#if form && "revoked" in form && form.revoked}
      <p role="status" class="text-success text-xs">Compile key revoked.</p>
    {/if}

    <form
      method="POST"
      action="?/create"
      {@attach (element) => {
        const { destroy } = enhance(element, () => {
          dismissedKey = false;
        });
        return destroy;
      }}
      class="border-border bg-muted/50 flex items-end gap-2 rounded-lg border p-4"
    >
      <Field class="flex-1">
        <FieldLabel>Key name</FieldLabel>
        <Input name="name" placeholder="CI build key" maxlength={80} required />
      </Field>
      <Button type="submit">Create key</Button>
    </form>

    {#if createdKey}
      <div
        class="border-success/40 bg-success/10 space-y-2 rounded-lg border p-3 text-xs"
      >
        <p class="text-foreground font-medium">
          Copy this key now. Texfolia shows it only once.
        </p>
        <input
          type="text"
          readonly
          aria-label="Copy this key now. Texfolia shows it only once."
          value={createdKey}
          class="border-border bg-background w-full rounded border px-2 py-1 font-mono text-xs"
        />
        <div class="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onclick={() => copyKey(createdKey)}
          >
            {#if copied}
              <Check class="size-3.5" aria-hidden="true" />
              <span>Copied</span>
            {:else}
              <Copy class="size-3.5" aria-hidden="true" />
              <span>Copy key</span>
            {/if}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onclick={() => {
              dismissedKey = true;
            }}
          >
            Dismiss
          </Button>
        </div>
      </div>
    {/if}

    <section class={settingsStyles.group}>
      <h2>Active keys</h2>
      <div class={settingsStyles.items}>
        {#if data.keys.length === 0}
          <p class="text-muted-foreground px-4 py-6 text-center text-xs">
            No compile keys.
          </p>
        {:else}
          {#each data.keys as key (key.id)}
            <div class={settingsStyles.item}>
              <div>
                <p class="font-medium">{key.name}</p>
                <p class="text-muted-foreground font-mono text-xs">
                  {key.start}…
                </p>
              </div>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                aria-label="Revoke {key.name}"
                onclick={() => {
                  pendingRevoke = { id: key.id, name: key.name };
                }}
              >
                Revoke
              </Button>
            </div>
          {/each}
        {/if}
      </div>
    </section>
  </div>
</div>

<AlertDialog
  open={Boolean(pendingRevoke)}
  onOpenChange={(open) => {
    if (!open) pendingRevoke = null;
  }}
>
  <AlertDialogBackdrop class="fixed inset-0 z-50 bg-black/50" />
  <AlertDialogContent
    class="border-border bg-popover fixed inset-0 z-50 m-auto w-[min(24rem,calc(100vw-2rem))] rounded-xl border p-5 shadow-xl"
  >
    <AlertDialogTitle class="text-sm font-semibold">
      Revoke {pendingRevoke?.name}?
    </AlertDialogTitle>
    <AlertDialogDescription class="text-muted-foreground mt-1 text-xs">
      Requests using this key will immediately fail with 401 Unauthorized.
    </AlertDialogDescription>
    <div class="mt-4 flex justify-end gap-2">
      <AlertDialogClose>
        {#snippet render({ props })}
          <Button {...props} variant="outline" size="sm">Cancel</Button>
        {/snippet}
      </AlertDialogClose>
      <form method="POST" action="?/revoke">
        <input type="hidden" name="id" value={pendingRevoke?.id ?? ""} />
        <Button type="submit" variant="destructive" size="sm">Revoke key</Button
        >
      </form>
    </div>
  </AlertDialogContent>
</AlertDialog>
