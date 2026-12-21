<script lang="ts">
  import { authClient } from "#lib/auth-client.ts";
  import * as AlertDialog from "#lib/components/ui/alert-dialog/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import * as Frame from "#lib/components/ui/frame/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";

  import type { ActionData, PageData } from "./$types";

  let { data, form }: { data: PageData; form: ActionData } = $props();

  let profileName = $state("");
  $effect(() => {
    profileName = data.profileName;
  });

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

<div class="flex flex-col gap-6">
  <header class="flex flex-col gap-1">
    <h1 class="text-xl font-semibold tracking-tight">Account</h1>
    <p class="text-muted-foreground text-[0.8125rem]">
      Manage your profile details, email address, and session.
    </p>
  </header>

  <div class="flex flex-col gap-5">
    <Frame.Root>
      <Frame.Header>
        <div class="flex flex-col gap-0.5">
          <Frame.Title>Profile</Frame.Title>
          <Frame.Description>
            How your name appears to collaborators.
          </Frame.Description>
        </div>
      </Frame.Header>
      <Frame.Panel>
        <form
          method="POST"
          action="?/updateProfile"
          class="flex flex-col gap-3.5"
        >
          <Field.Root>
            <Field.Label>Display name</Field.Label>
            <Input name="name" bind:value={profileName} required />
          </Field.Root>
          <Field.Root>
            <Field.Label>Current email</Field.Label>
            <Input value={data.user?.email ?? ""} readonly />
          </Field.Root>
          {#if form && "error" in form && form.error}
            <Alert.Root variant="error">
              <Alert.Description>{String(form.error)}</Alert.Description>
            </Alert.Root>
          {/if}
          {#if form && "saved" in form && form.saved}
            <Alert.Root variant="success">
              <Alert.Description>Profile saved.</Alert.Description>
            </Alert.Root>
          {/if}
          <div>
            <Button type="submit" size="sm">Save profile</Button>
          </div>
        </form>
      </Frame.Panel>
    </Frame.Root>

    <Frame.Root>
      <Frame.Header>
        <div class="flex flex-col gap-0.5">
          <Frame.Title>Change email</Frame.Title>
          <Frame.Description>
            We'll send a verification link to your current address.
          </Frame.Description>
        </div>
      </Frame.Header>
      <Frame.Panel>
        <form onsubmit={changeEmail} class="flex flex-col gap-3.5">
          <Field.Root>
            <Field.Label>New email address</Field.Label>
            <Input
              type="email"
              bind:value={newEmail}
              placeholder="new@university.edu"
              required
            />
          </Field.Root>
          {#if emailMsg}
            <Alert.Root variant="info">
              <Alert.Description>{emailMsg}</Alert.Description>
            </Alert.Root>
          {/if}
          <div>
            <Button variant="outline" size="sm" type="submit" loading={busy}>
              Send confirmation
            </Button>
          </div>
        </form>
      </Frame.Panel>
    </Frame.Root>

    <Frame.Root>
      <Frame.Header>
        <Frame.Title>Session</Frame.Title>
      </Frame.Header>
      <Frame.Panel flush>
        <div
          class="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
        >
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="text-sm font-medium">Sign out</span>
            <span class="text-muted-foreground text-xs">
              Sign out of your current Texfolia session.
            </span>
          </div>
          <Button variant="outline" size="sm" onclick={signOut}>
            Sign out
          </Button>
        </div>
      </Frame.Panel>
    </Frame.Root>

    <Frame.Root>
      <Frame.Header>
        <Frame.Title>Danger zone</Frame.Title>
      </Frame.Header>
      <Frame.Panel flush>
        <div
          class="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
        >
          <div class="flex min-w-0 flex-col gap-0.5">
            <span class="text-destructive-foreground text-sm font-medium">
              Delete account
            </span>
            <span class="text-muted-foreground text-xs">
              Permanently delete your Texfolia account and personal projects
              after email confirmation.
            </span>
          </div>
          <Button
            variant="destructive"
            size="sm"
            onclick={() => {
              deleteOpen = true;
            }}
          >
            Delete account
          </Button>
        </div>
        {#if deleteMsg}
          <div class="px-5 pb-4">
            <Alert.Root variant="info">
              <Alert.Description>{deleteMsg}</Alert.Description>
            </Alert.Root>
          </div>
        {/if}
      </Frame.Panel>
    </Frame.Root>
  </div>
</div>

<AlertDialog.Root bind:open={deleteOpen}>
  <AlertDialog.Backdrop />
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Confirm account deletion</AlertDialog.Title>
      <AlertDialog.Description>
        We will send a confirmation link to {data.user?.email ?? "your email"}.
      </AlertDialog.Description>
    </AlertDialog.Header>
    <AlertDialog.Footer>
      <AlertDialog.Close>
        {#snippet render({ props })}
          <Button {...props} variant="outline" size="sm">Cancel</Button>
        {/snippet}
      </AlertDialog.Close>
      <Button
        variant="destructive"
        size="sm"
        loading={busy}
        onclick={deleteAccount}
      >
        Send deletion link
      </Button>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
