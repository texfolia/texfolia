<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import { Check, Link2, Trash2, X } from "@lucide/svelte";
  import {
    Dialog,
    DialogBackdrop,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogTitle,
  } from "@ui-sdk/svelte/dialog";

  import Button from "#lib/components/ui/button.svelte";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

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

  let {
    workspace,
    ownerName = "Owner",
    collaborators = [] as Collaborator[],
    shareLinks = [] as ShareLink[],
    createdShareUrl = null as string | null,
  }: {
    workspace: ProjectWorkspaceState;
    ownerName?: string;
    collaborators?: Collaborator[];
    shareLinks?: ShareLink[];
    createdShareUrl?: string | null;
  } = $props();

  let inviteEmail = $state("");
  let inviteRole = $state<"editor" | "reviewer" | "viewer">("editor");
  let linkRole = $state<"viewer" | "reviewer" | "editor">("viewer");
  let copiedUrl = $state(false);
  let statusMessage = $state("");
  let localShareUrl = $state<string | null>(null);
  let inviteInput: HTMLInputElement | undefined = $state();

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
        } catch {
          // fall through to invalidateAll
        }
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

  const shownShareUrl = $derived(localShareUrl ?? createdShareUrl);

  $effect(() => {
    if (workspace.shareDialogOpen && workspace.canManage) {
      queueMicrotask(() => {
        inviteInput?.focus();
      });
    }
  });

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

<Dialog
  open={workspace.shareDialogOpen}
  onOpenChange={(open) => {
    workspace.shareDialogOpen = open;
  }}
>
  <DialogBackdrop class="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px]" />
  <DialogContent
    class="border-border bg-popover text-popover-foreground fixed inset-0 z-50 m-auto h-fit w-[min(32rem,calc(100vw-2rem))] rounded-xl border p-5 shadow-2xl"
  >
    <div class="flex items-start justify-between gap-4">
      <div>
        <DialogTitle class="text-base font-semibold"
          >Share this project</DialogTitle
        >
        <DialogDescription class="text-muted-foreground mt-0.5 text-xs">
          Invite people by email, or send a link.
        </DialogDescription>
      </div>
      <DialogClose
        aria-label="Close"
        class="text-muted-foreground hover:bg-hover hover:text-foreground grid size-7 place-items-center rounded-md"
      >
        <X class="size-4" aria-hidden="true" />
      </DialogClose>
    </div>

    <div class="mt-4 space-y-5">
      {#if workspace.canManage}
        <form
          method="POST"
          action="?/addCollaborator"
          class="flex items-center gap-2"
        >
          <input
            bind:this={inviteInput}
            type="email"
            name="email"
            required
            data-slot="combobox-input"
            bind:value={inviteEmail}
            placeholder="Add people by email"
            class="border-border bg-background focus:ring-ring h-8 min-w-0 flex-1 rounded-md border px-2.5 text-xs outline-none focus:ring-2"
          />
          <select
            name="role"
            bind:value={inviteRole}
            class="border-border bg-background h-8 rounded-md border px-2 text-xs"
          >
            <option value="editor">Editor</option>
            <option value="reviewer">Reviewer</option>
            <option value="viewer">Viewer</option>
          </select>
          <Button type="submit" size="sm">Invite</Button>
        </form>
      {/if}

      <div class="space-y-2">
        <h3 class="text-muted-foreground text-xs font-semibold">
          People with access
        </h3>
        <div class="divide-border border-border divide-y rounded-lg border">
          <div class="flex items-center justify-between px-3 py-2 text-xs">
            <span class="font-medium">{ownerName}</span>
            <span class="text-muted-foreground">Owner</span>
          </div>
          {#each collaborators as member (member.id)}
            <div
              class="flex items-center justify-between gap-2 px-3 py-2 text-xs"
            >
              <div class="min-w-0">
                <div class="truncate font-medium">{member.name}</div>
                <div class="text-muted-foreground truncate text-[11px]">
                  {member.email}
                </div>
              </div>
              <div class="flex items-center gap-1.5">
                <span
                  class="bg-muted rounded px-1.5 py-0.5 text-[11px] capitalize"
                >
                  {member.role}
                </span>
                {#if workspace.canManage}
                  <form method="POST" action="?/removeCollaborator">
                    <input type="hidden" name="userId" value={member.userId} />
                    <button
                      type="submit"
                      aria-label="Remove {member.name}"
                      class="text-muted-foreground hover:bg-hover hover:text-destructive grid size-6 place-items-center rounded"
                    >
                      <Trash2 class="size-3.5" aria-hidden="true" />
                    </button>
                  </form>
                {/if}
              </div>
            </div>
          {:else}
            <div class="text-muted-foreground px-3 py-2 text-xs">
              Only you can open this project.
            </div>
          {/each}
        </div>
      </div>

      <div class="space-y-2">
        <h3 class="text-muted-foreground text-xs font-semibold">
          Anyone with the link
        </h3>
        {#if workspace.canManage}
          <form
            method="POST"
            action="?/createShareLink"
            onsubmit={handleCreateShareLink}
            class="border-border flex items-center gap-2 rounded-lg border p-2.5"
          >
            <Link2
              class="text-muted-foreground size-4 shrink-0"
              aria-hidden="true"
            />
            <div class="min-w-0 flex-1">
              <div class="text-xs font-medium">Create share link</div>
              <div class="text-muted-foreground text-[11px]">
                {linkRole === "viewer"
                  ? "Opens without an account"
                  : "Asks people to sign in first"}
              </div>
            </div>
            <select
              name="role"
              bind:value={linkRole}
              class="border-border bg-background h-7 rounded border px-2 text-xs"
            >
              <option value="viewer">Viewer</option>
              <option value="reviewer">Reviewer</option>
              <option value="editor">Editor</option>
            </select>
            <Button type="submit" size="sm" variant="outline">Copy link</Button>
          </form>

          {#if shownShareUrl}
            <div
              class="border-success/40 bg-success/10 flex items-center gap-2 rounded-md border p-2 text-xs"
            >
              <input
                type="text"
                readonly
                aria-label="New share link"
                value={shownShareUrl}
                class="min-w-0 flex-1 bg-transparent font-mono text-[11px] outline-none"
                onfocus={(e) => e.currentTarget.select()}
              />
              <Button
                type="button"
                size="xs"
                variant="outline"
                onclick={() => shownShareUrl && copyUrl(shownShareUrl)}
              >
                {#if copiedUrl}
                  <Check class="size-3.5" aria-hidden="true" />
                  <span>Copied</span>
                {:else}
                  <Link2 class="size-3.5" aria-hidden="true" />
                  <span>Copy</span>
                {/if}
              </Button>
            </div>
          {/if}

          {#if shareLinks.length > 0}
            <div class="space-y-1.5">
              {#each shareLinks as link, idx (link.id)}
                {const label = $derived(
                  link.role === "viewer"
                    ? "View"
                    : link.role === "reviewer"
                      ? "Review"
                      : "Edit",
                )}
                <div
                  class="border-border flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs"
                >
                  <span class="truncate">
                    {label} link {idx + 1}
                  </span>
                  <form
                    method="POST"
                    action="?/revokeShareLink"
                    onsubmit={handleRevokeShareLink}
                  >
                    <input type="hidden" name="linkId" value={link.id} />
                    <Button
                      type="submit"
                      size="sm"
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
          <p class="text-muted-foreground text-xs">
            Ask a project manager for an invite link.
          </p>
        {/if}
      </div>
    </div>

    {#if statusMessage}
      <p class="text-muted-foreground mt-3 text-xs" role="status">
        {statusMessage}
      </p>
    {/if}
  </DialogContent>
</Dialog>
