<script lang="ts">
  import { Check, Link2, Trash2 } from "@lucide/svelte";

  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import {
    changeSharing,
    createShareLink,
    projectSharing,
  } from "#lib/projects/sharing.remote.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";
  import { remoteErrorMessage } from "#lib/remote-error.ts";

  import styles from "./project-panels.module.css";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

  type ShareRole = Parameters<typeof createShareLink>[0]["role"];
  const roleOptions: { value: ShareRole; label: string; access: string }[] = [
    { value: "editor", label: "Editor", access: "Edit" },
    { value: "reviewer", label: "Reviewer", access: "Review" },
    { value: "viewer", label: "Viewer", access: "View" },
  ];

  const query = $derived(
    workspace.shareDialogOpen ? projectSharing(workspace.projectId) : undefined,
  );
  const sharing = $derived(query?.current);
  let inviteEmail = $state("");
  let inviteRole = $state<ShareRole | null>("editor");
  let linkRole = $state<ShareRole | null>("viewer");
  let copiedUrl = $state(false);
  let statusMessage = $state("");
  let shareUrl = $state<string | null>(null);

  async function run(work: () => Promise<void>) {
    statusMessage = "";
    try {
      await work();
    } catch (cause) {
      statusMessage = remoteErrorMessage(cause, "Could not update sharing");
    }
  }

  function invite(event: SubmitEvent) {
    event.preventDefault();
    return run(async () => {
      await changeSharing({
        projectId: workspace.projectId,
        action: "add",
        email: inviteEmail,
        role: inviteRole ?? "editor",
      });
      inviteEmail = "";
    });
  }

  function createLink(event: SubmitEvent) {
    event.preventDefault();
    return run(async () => {
      shareUrl = await createShareLink({
        projectId: workspace.projectId,
        role: linkRole ?? "viewer",
      });
      await copyUrl(shareUrl);
    });
  }

  function removeCollaborator(userId: string) {
    return run(() =>
      changeSharing({
        projectId: workspace.projectId,
        action: "remove",
        userId,
      }),
    );
  }

  function revokeLink(linkId: string) {
    return run(async () => {
      await changeSharing({
        projectId: workspace.projectId,
        action: "revoke-link",
        linkId,
      });
      shareUrl = null;
    });
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      copiedUrl = true;
      statusMessage = "Share link copied to clipboard.";
      setTimeout(() => {
        copiedUrl = false;
      }, 2000);
    } catch {
      statusMessage = url;
    }
  }
</script>

<Dialog.Root
  open={workspace.shareDialogOpen}
  onOpenChange={(open) => {
    workspace.shareDialogOpen = open;
  }}
>
  <Dialog.Backdrop />
  <Dialog.Content width="32rem">
    <Dialog.Header>
      <Dialog.Title>Share this project</Dialog.Title>
      <Dialog.Description>
        Invite people by email, or send a link.
      </Dialog.Description>
    </Dialog.Header>
    <Dialog.Body>
      <div class={styles.stack} style="gap: 1rem">
        {#if workspace.canManage}
          <form
            onsubmit={invite}
            class={styles.inlineRow}
            style="flex-wrap: nowrap; gap: 0.5rem"
          >
            <Input
              type="email"
              name="email"
              size="sm"
              required
              bind:value={inviteEmail}
              placeholder="Add people by email"
              aria-label="Collaborator email"
              class={styles.truncate}
            />
            <Select.Root bind:value={inviteRole}>
              <Select.Trigger size="sm" aria-label="Collaborator role">
                <Select.Value placeholder="Role" />
              </Select.Trigger>
              <Select.Content>
                {#each roleOptions as opt (opt.value)}
                  <Select.Item value={opt.value}>{opt.label}</Select.Item>
                {/each}
              </Select.Content>
            </Select.Root>
            <Button type="submit" size="sm">Invite</Button>
          </form>
        {/if}

        <div class={styles.stack}>
          <h3 class={styles.panelTitle}>People with access</h3>
          <div
            style="border: 1px solid var(--border); border-radius: var(--radius-lg); overflow: hidden"
          >
            {#each sharing?.owners as owner (owner.id)}
              <div
                style="display: flex; align-items: center; justify-content: space-between; padding: 0.5rem 0.75rem; font-size: 0.8125rem"
              >
                <span style="font-weight: 500">{owner.name}</span>
                <Badge variant="secondary" size="sm">Owner</Badge>
              </div>
            {/each}
            {#each sharing?.collaborators as member (member.id)}
              <div
                style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.5rem 0.75rem; border-top: 1px solid var(--border); font-size: 0.8125rem"
              >
                <div class={styles.truncate}>
                  <div style="font-weight: 500">{member.name}</div>
                  <div class={styles.tabular}>{member.email}</div>
                </div>
                <div style="display: flex; align-items: center; gap: 0.375rem">
                  <Badge variant="outline" size="sm">{member.role}</Badge>
                  {#if workspace.canManage}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="Remove {member.name}"
                      onclick={() => removeCollaborator(member.id)}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  {/if}
                </div>
              </div>
            {:else}
              <div
                style="padding: 0.5rem 0.75rem; border-top: 1px solid var(--border); font-size: 0.75rem; color: var(--muted-foreground)"
              >
                {sharing ? "Only you can open this project." : "Loading…"}
              </div>
            {/each}
          </div>
        </div>

        <div class={styles.stack}>
          <div class={styles.panelTitle}>Anyone with the link</div>
          {#if workspace.canManage}
            <form
              onsubmit={createLink}
              style="display: flex; align-items: center; gap: 0.5rem; padding: 0.625rem 0.75rem; border: 1px solid var(--border); border-radius: var(--radius-lg)"
            >
              <Link2 size={15} aria-hidden="true" />
              <div class={styles.truncate}>
                <div style="font-size: 0.8125rem; font-weight: 500">
                  Create share link
                </div>
                <div class={styles.tabular}>
                  {linkRole === "viewer"
                    ? "Opens without an account"
                    : "Asks people to sign in first"}
                </div>
              </div>
              <Select.Root bind:value={linkRole}>
                <Select.Trigger size="sm" aria-label="Share link role">
                  <Select.Value placeholder="Role" />
                </Select.Trigger>
                <Select.Content>
                  {#each roleOptions as opt (opt.value)}
                    <Select.Item value={opt.value}>{opt.label}</Select.Item>
                  {/each}
                </Select.Content>
              </Select.Root>
              <Button type="submit" size="sm" variant="outline"
                >Copy link</Button
              >
            </form>

            {#if shareUrl}
              <Alert.Root variant="success">
                <Alert.Title>Share link created</Alert.Title>
                <Alert.Description>
                  <div
                    style="display: flex; align-items: center; gap: 0.5rem; margin-top: 0.375rem"
                  >
                    <Input
                      size="sm"
                      readonly
                      aria-label="New share link"
                      value={shareUrl}
                      class={styles.truncate}
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onclick={() => shareUrl && copyUrl(shareUrl)}
                    >
                      {#if copiedUrl}
                        <Check aria-hidden="true" />
                        <span>Copied</span>
                      {:else}
                        <Link2 aria-hidden="true" />
                        <span>Copy</span>
                      {/if}
                    </Button>
                  </div>
                </Alert.Description>
              </Alert.Root>
            {/if}

            {#if sharing?.links.length}
              <div class={styles.stackTight}>
                {#each sharing.links as link, idx (link.id)}
                  {const label = $derived(
                    roleOptions.find(({ value }) => value === link.role)
                      ?.access,
                  )}
                  <div
                    style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.375rem 0.625rem; border: 1px solid var(--border); border-radius: var(--radius-md); font-size: 0.8125rem"
                  >
                    <span class={styles.truncate}>{label} link {idx + 1}</span>
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      aria-label="Revoke {label} link {idx + 1}"
                      onclick={() => revokeLink(link.id)}
                    >
                      Revoke
                    </Button>
                  </div>
                {/each}
              </div>
            {/if}
          {:else}
            <p class={styles.muted}>
              Ask a project manager for an invite link.
            </p>
          {/if}
        </div>

        {#if statusMessage}
          <p class={styles.muted} role="status">{statusMessage}</p>
        {/if}
      </div>
    </Dialog.Body>
    <Dialog.Close aria-label="Close" />
  </Dialog.Content>
</Dialog.Root>
