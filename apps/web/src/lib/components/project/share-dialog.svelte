<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import { Check, Link2, Trash2 } from "@lucide/svelte";

  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Dialog from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./project-panels.module.css";

  type Collaborator = {
    id: string;
    userId: string;
    name: string;
    email: string;
    role: string;
  };

  type ShareLink = {
    id: string;
    token: string;
    role: string;
    createdAt: string | Date;
  };

  interface Props {
    workspace: ProjectWorkspaceState;
    ownerName?: string;
    collaborators?: Collaborator[];
    shareLinks?: ShareLink[];
    createdShareUrl?: string | null;
  }

  let {
    workspace,
    ownerName = "Owner",
    collaborators = [],
    shareLinks = [],
    createdShareUrl = null,
  }: Props = $props();

  const roleOptions = [
    { value: "editor", label: "Editor" },
    { value: "reviewer", label: "Reviewer" },
    { value: "viewer", label: "Viewer" },
  ] as const;

  let inviteEmail = $state("");
  let inviteRole = $state<string | null>("editor");
  let linkRole = $state<string | null>("viewer");
  let copiedUrl = $state(false);
  let statusMessage = $state("");
  let localShareUrl = $state<string | null>(null);

  const shownShareUrl = $derived(localShareUrl ?? createdShareUrl);

  async function handleCreateShareLink(e: SubmitEvent) {
    e.preventDefault();
    const formEl = e.currentTarget as HTMLFormElement;
    const res = await fetch(formEl.action, {
      method: "POST",
      body: new FormData(formEl),
      headers: { accept: "application/json" },
    });
    if (res.ok) {
      const payload = (await res.json().catch(() => null)) as {
        data?: string;
      } | null;
      if (payload?.data) {
        try {
          const parsed = JSON.parse(payload.data) as unknown[];
          const urlVal = parsed.find(
            (v): v is string => typeof v === "string" && v.includes("/share/"),
          );
          if (urlVal) {
            localShareUrl = urlVal;
            void copyUrl(urlVal);
          }
        } catch {}
      }
      await invalidateAll();
    }
  }

  async function handleRevokeShareLink(e: SubmitEvent) {
    e.preventDefault();
    const formEl = e.currentTarget as HTMLFormElement;
    const res = await fetch(formEl.action, {
      method: "POST",
      body: new FormData(formEl),
      headers: { accept: "application/json" },
    });
    if (res.ok) {
      localShareUrl = null;
      await invalidateAll();
    }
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
            method="POST"
            action="?/addCollaborator"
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
            <input type="hidden" name="role" value={inviteRole ?? "editor"} />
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
            <div
              style="display: flex; align-items: center; justify-content: space-between; padding: 0.5rem 0.75rem; font-size: 0.8125rem"
            >
              <span style="font-weight: 500">{ownerName}</span>
              <Badge variant="secondary" size="sm">Owner</Badge>
            </div>
            {#each collaborators as member (member.id)}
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
                    <form method="POST" action="?/removeCollaborator">
                      <input
                        type="hidden"
                        name="userId"
                        value={member.userId}
                      />
                      <Button
                        type="submit"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Remove {member.name}"
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    </form>
                  {/if}
                </div>
              </div>
            {:else}
              <div
                style="padding: 0.5rem 0.75rem; border-top: 1px solid var(--border); font-size: 0.75rem; color: var(--muted-foreground)"
              >
                Only you can open this project.
              </div>
            {/each}
          </div>
        </div>

        <div class={styles.stack}>
          <div class={styles.panelTitle}>Anyone with the link</div>
          {#if workspace.canManage}
            <form
              method="POST"
              action="?/createShareLink"
              onsubmit={handleCreateShareLink}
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
              <input type="hidden" name="role" value={linkRole ?? "viewer"} />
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

            {#if shownShareUrl}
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
                      value={shownShareUrl}
                      class={styles.truncate}
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onclick={() => shownShareUrl && copyUrl(shownShareUrl)}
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

            {#if shareLinks.length > 0}
              <div class={styles.stackTight}>
                {#each shareLinks as link, idx (link.id)}
                  {const label = $derived(
                    link.role === "viewer"
                      ? "View"
                      : link.role === "reviewer"
                        ? "Review"
                        : "Edit",
                  )}
                  <div
                    style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.375rem 0.625rem; border: 1px solid var(--border); border-radius: var(--radius-md); font-size: 0.8125rem"
                  >
                    <span class={styles.truncate}>{label} link {idx + 1}</span>
                    <form
                      method="POST"
                      action="?/revokeShareLink"
                      onsubmit={handleRevokeShareLink}
                    >
                      <input type="hidden" name="linkId" value={link.id} />
                      <Button
                        type="submit"
                        size="xs"
                        variant="ghost"
                        aria-label="Revoke {label} link {idx + 1}"
                      >
                        Revoke
                      </Button>
                    </form>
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
