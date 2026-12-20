<script lang="ts">
  import { X } from "@lucide/svelte";
  import {
    Dialog,
    DialogBackdrop,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
  } from "@ui-sdk/svelte/dialog";
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import { Input } from "@ui-sdk/svelte/input";

  import { authClient } from "#lib/auth-client.ts";
  import Button from "#lib/components/ui/button.svelte";

  import type { ActionData, PageData } from "./$types";

  import settingsStyles from "#lib/components/settings/settings.module.css";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let profileName = $derived(data.profileName);
  let newEmail = $state("");
  let emailMsg = $state("");
  let deleteMsg = $state("");
  let deleteOpen = $state(false);
  let busy = $state(false);

  async function changeEmail(event: SubmitEvent) {
    event.preventDefault();
    if (!newEmail.trim() || busy) return;
    busy = true;
    emailMsg = "";
    const res = await authClient.changeEmail({
      newEmail: newEmail.trim(),
      callbackURL: "/settings/account",
    });
    busy = false;
    emailMsg = res.error
      ? res.error.message || "Could not start email change."
      : "Confirmation link sent to your current email.";
  }

  async function deleteAccount() {
    if (busy) return;
    busy = true;
    deleteMsg = "";
    const res = await authClient.deleteUser({ callbackURL: "/" });
    busy = false;
    if (res.error) {
      deleteMsg = res.error.message || "Could not request account deletion.";
      return;
    }
    deleteMsg =
      "Deletion confirmation email sent. Follow the link to complete removal.";
    deleteOpen = false;
  }

  async function signOut() {
    await authClient.signOut();
    window.location.assign("/login");
  }
</script>

<svelte:head><title>Account | Texfolia</title></svelte:head>

<div class={settingsStyles.page}>
  <header class={settingsStyles.header}>
    <h1 class="text-xl font-semibold tracking-tight">Account</h1>
    <p class="text-muted-foreground text-xs">
      Manage your profile details, email, and session.
    </p>
  </header>

  <div class={settingsStyles.stack}>
    <form
      method="POST"
      action="?/updateProfile"
      class="border-border bg-muted/50 space-y-4 rounded-lg border p-4"
    >
      <Field>
        <FieldLabel>Display name</FieldLabel>
        <Input name="name" bind:value={profileName} required />
      </Field>
      <Field>
        <FieldLabel>Current email</FieldLabel>
        <Input value={data.user.email} readonly />
      </Field>
      {#if form && "error" in form && form.error}
        <p role="alert" class="text-destructive text-xs">{form.error}</p>
      {/if}
      {#if form && "saved" in form && form.saved}
        <p role="status" class="text-success text-xs">Profile saved.</p>
      {/if}
      <Button type="submit">Save profile</Button>
    </form>

    <form
      onsubmit={changeEmail}
      class="border-border bg-muted/50 space-y-3 rounded-lg border p-4 text-xs"
    >
      <h2 class="text-sm font-semibold">Change email</h2>
      <Field>
        <FieldLabel>New email address</FieldLabel>
        <Input
          type="email"
          bind:value={newEmail}
          placeholder="new@university.edu"
          required
        />
      </Field>
      {#if emailMsg}
        <p class="text-muted-foreground" role="status">{emailMsg}</p>
      {/if}
      <Button variant="outline" type="submit" disabled={busy}>
        Send confirmation
      </Button>
    </form>

    <section class={settingsStyles.group}>
      <h2>Session</h2>
      <div class={settingsStyles.items}>
        <div class={settingsStyles.item}>
          <div>
            <p class="font-medium">Sign out</p>
            <p class="text-muted-foreground text-xs">
              Sign out of your current Texfolia session.
            </p>
          </div>
          <Button variant="outline" type="button" onclick={signOut}>
            Sign out
          </Button>
        </div>
      </div>
    </section>

    <section class={settingsStyles.group}>
      <h2 class="text-destructive">Danger zone</h2>
      <div
        class="border-destructive/30 space-y-3 rounded-lg border p-4 text-xs"
      >
        <p class="text-muted-foreground">
          Permanently delete your Texfolia account and personal projects after
          email confirmation.
        </p>
        {#if deleteMsg}
          <p class="text-muted-foreground" role="status">{deleteMsg}</p>
        {/if}
        <Button
          type="button"
          variant="destructive"
          onclick={() => {
            deleteOpen = true;
          }}
        >
          Delete account
        </Button>
      </div>
    </section>
  </div>
</div>

<Dialog
  open={deleteOpen}
  onOpenChange={(open) => {
    deleteOpen = open;
  }}
>
  <DialogBackdrop class="fixed inset-0 z-50 bg-black/50" />
  <DialogContent
    class="border-border bg-popover fixed top-1/2 left-1/2 z-50 w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-xl border p-5 shadow-xl"
  >
    <div class="flex items-start justify-between gap-3">
      <div>
        <DialogTitle class="text-sm font-semibold">
          Confirm account deletion
        </DialogTitle>
        <DialogDescription class="text-muted-foreground mt-1 text-xs">
          We will send a confirmation link to {data.user.email}.
        </DialogDescription>
      </div>
      <DialogClose
        aria-label="Close"
        class="text-muted-foreground hover:bg-hover hover:text-foreground grid size-7 place-items-center rounded-md"
      >
        <X class="size-4" aria-hidden="true" />
      </DialogClose>
    </div>
    {#if deleteMsg}
      <p class="text-destructive text-xs" role="alert">{deleteMsg}</p>
    {/if}
    <div class="flex justify-end gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onclick={() => {
          deleteOpen = false;
        }}
      >
        Cancel
      </Button>
      <Button
        variant="destructive"
        size="sm"
        type="button"
        onclick={deleteAccount}
        disabled={busy}
      >
        Send deletion link
      </Button>
    </div>
  </DialogContent>
</Dialog>
