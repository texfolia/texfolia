<script lang="ts">
  import { onMount } from "svelte";

  import Button from "#lib/components/ui/button.svelte";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  let { workspace }: { workspace: ProjectWorkspaceState } = $props();

  type GitStatus = {
    linked?: boolean;
    remoteUrl?: string | null;
    branch?: string;
    branches?: string[];
    changes?: { path: string; status: string }[];
    commits?: { oid: string; message: string; author?: string }[];
  };

  let status = $state<GitStatus | null>(null);
  let diffText = $state("");
  let loading = $state(false);
  let error = $state("");
  let info = $state("");

  let remoteUrlInput = $state("");
  let branchSelect = $state("main");
  let newBranchName = $state("");
  let commitMessage = $state("");
  let confirmingUnlink = $state(false);

  async function callGit(body: Record<string, unknown>) {
    loading = true;
    error = "";
    info = "";
    try {
      const res = await fetch(`/api/git/${workspace.projectId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        error?: string;
        status?: GitStatus;
        diff?: string;
        branch?: string;
        message?: string;
      };
      if (!res.ok) {
        error = data.error || "Git request failed.";
      } else {
        if (data.status) status = data.status;
        if (typeof data.diff === "string") diffText = data.diff;
        if (data.branch) {
          workspace.gitBranch = data.branch;
          branchSelect = data.branch;
        }
        if (data.message) info = data.message;
      }
    } catch (err) {
      error = err instanceof Error ? err.message : "Network error.";
    } finally {
      loading = false;
    }
  }

  async function refreshStatus() {
    loading = true;
    error = "";
    try {
      const res = await fetch(`/api/git/${workspace.projectId}`);
      if (res.ok) {
        const data = (await res.json()) as GitStatus;
        status = data;
        if (data.branch) {
          workspace.gitBranch = data.branch;
          branchSelect = data.branch;
        }
      }
    } catch {
      error = "Could not load Git status.";
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    refreshStatus();
  });
</script>

<section
  aria-label="Git repository"
  class="bg-background flex h-full min-h-0 flex-col gap-3 overflow-auto p-3 text-xs"
>
  {#if error}
    <div
      class="border-destructive/40 bg-destructive/10 text-destructive rounded border p-2"
    >
      {error}
    </div>
  {/if}
  {#if info}
    <div class="border-border bg-muted/50 text-foreground rounded border p-2">
      {info}
    </div>
  {/if}

  <div class="flex flex-wrap items-center gap-1.5">
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={loading}
      onclick={refreshStatus}
    >
      Refresh status
    </Button>
    {#if status?.branch}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={loading}
        onclick={() => callGit({ action: "diff" })}
      >
        Show diff
      </Button>
    {/if}
  </div>

  {#if status?.remoteUrl}
    <div
      class="border-border bg-chrome-panel space-y-2 rounded-lg border p-2.5"
    >
      <div class="text-muted-foreground truncate font-mono text-[11px]">
        {status.remoteUrl}
      </div>
      {#if workspace.canWrite}
        <div class="flex flex-wrap gap-1.5">
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onclick={() => callGit({ action: "pull" })}
          >
            Pull
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={loading}
            onclick={() => callGit({ action: "push" })}
          >
            Push
          </Button>
        </div>
      {/if}
    </div>
  {:else}
    <form
      class="border-border bg-chrome-panel space-y-2 rounded-lg border p-2.5"
      onsubmit={(e) => {
        e.preventDefault();
        if (!remoteUrlInput.trim()) return;
        callGit({ action: "link", remoteUrl: remoteUrlInput.trim() });
      }}
    >
      <p class="text-muted-foreground">No repository is linked.</p>
      <input
        type="url"
        required
        bind:value={remoteUrlInput}
        placeholder="https://github.com/org/repo.git"
        class="border-border bg-background h-7 w-full rounded border px-2 text-xs"
      />
      <div class="flex flex-wrap items-center gap-1.5">
        <Button type="submit" size="sm" variant="outline" disabled={loading}>
          Link repository
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onclick={() => {
            window.location.href = "/settings/connections";
          }}
        >
          Connect GitHub
        </Button>
      </div>
    </form>
  {/if}

  <div class="space-y-2">
    <div class="font-medium">
      Current branch <code class="bg-muted rounded px-1 py-0.5"
        >{status?.branch ?? "main"}</code
      >
    </div>

    {#if status?.changes && status.changes.length > 0}
      <ul class="space-y-1">
        {#each status.changes as change (change.path)}
          <li
            class="border-border flex items-center justify-between rounded border px-2 py-1 font-mono text-[11px]"
          >
            <span class="truncate">{change.path}</span>
            <span class="text-muted-foreground">{change.status}</span>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="text-muted-foreground">Working tree clean.</p>
    {/if}

    {#if diffText}
      <pre
        class="border-border bg-chrome-panel max-h-48 overflow-auto rounded border p-2 font-mono text-[11px] whitespace-pre-wrap">{diffText}</pre>
    {/if}
  </div>

  {#if workspace.canWrite}
    <form
      class="border-border space-y-2 rounded-lg border p-2.5"
      onsubmit={(e) => {
        e.preventDefault();
        if (!commitMessage.trim()) return;
        const msg = commitMessage.trim();
        commitMessage = "";
        callGit({ action: "commit", message: msg });
      }}
    >
      <label class="block font-medium" for="git-commit-msg"
        >Commit changes</label
      >
      <textarea
        id="git-commit-msg"
        bind:value={commitMessage}
        rows={2}
        required
        placeholder="Commit message…"
        class="border-border bg-background w-full rounded border p-1.5 text-xs"
      ></textarea>
      <Button type="submit" size="sm" disabled={loading}>Commit changes</Button>
    </form>

    {#if status?.branches && status.branches.length > 0}
      <form
        class="flex items-center gap-1.5"
        onsubmit={(e) => {
          e.preventDefault();
          callGit({ action: "checkout", branch: branchSelect });
        }}
      >
        <select
          bind:value={branchSelect}
          aria-label="Switch branch"
          class="border-border bg-background h-7 min-w-0 flex-1 rounded border px-2 text-xs"
        >
          {#each status.branches as b (b)}
            <option value={b}>{b}</option>
          {/each}
        </select>
        <Button type="submit" size="sm" variant="outline" disabled={loading}>
          Switch branch
        </Button>
      </form>
    {/if}

    <form
      class="flex items-center gap-1.5"
      onsubmit={(e) => {
        e.preventDefault();
        if (!newBranchName.trim()) return;
        const b = newBranchName.trim();
        newBranchName = "";
        callGit({ action: "branch", branch: b });
      }}
    >
      <input
        type="text"
        bind:value={newBranchName}
        placeholder="New branch name"
        class="border-border bg-background h-7 min-w-0 flex-1 rounded border px-2 text-xs"
      />
      <Button type="submit" size="sm" variant="outline" disabled={loading}>
        Create branch
      </Button>
    </form>
  {/if}

  {#if status?.commits && status.commits.length > 0}
    <div class="space-y-1.5">
      <div class="text-muted-foreground font-medium">Recent commits</div>
      <ol class="space-y-1">
        {#each status.commits.slice(0, 10) as c (c.oid)}
          <li class="border-border rounded border px-2 py-1.5">
            <div class="flex items-center gap-1.5">
              <code class="text-muted-foreground text-[10px]"
                >{c.oid.slice(0, 8)}</code
              >
              <span class="truncate font-medium">{c.message}</span>
            </div>
            {#if c.author}
              <div class="text-muted-foreground text-[10px]">{c.author}</div>
            {/if}
          </li>
        {/each}
      </ol>
    </div>
  {/if}

  {#if status?.remoteUrl && workspace.canWrite}
    <div class="border-border border-t pt-2">
      {#if confirmingUnlink}
        <div class="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            onclick={() => {
              confirmingUnlink = false;
            }}
          >
            Cancel
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onclick={() => {
              confirmingUnlink = false;
              callGit({ action: "unlink" });
            }}
          >
            Remove history
          </Button>
        </div>
      {:else}
        <Button
          size="sm"
          variant="ghost"
          onclick={() => {
            confirmingUnlink = true;
          }}
        >
          Unlink repository
        </Button>
      {/if}
    </div>
  {/if}
</section>
