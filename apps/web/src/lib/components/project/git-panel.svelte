<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import {
    ArrowDownToLine,
    ArrowUpFromLine,
    FileDiff,
    GitBranch,
    RefreshCw,
    Unlink,
  } from "@lucide/svelte";
  import { onMount } from "svelte";

  import * as AlertDialog from "#lib/components/ui/alert-dialog/index.ts";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Empty from "#lib/components/ui/empty/index.ts";
  import * as Field from "#lib/components/ui/field/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import * as ScrollArea from "#lib/components/ui/scroll-area/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import * as Tabs from "#lib/components/ui/tabs/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { readAgentEvents } from "#lib/projects/agent-stream.ts";
  import type { ProjectWorkspaceState } from "#lib/projects/workspace-state.svelte.ts";

  import styles from "./git-panel.module.css";

  interface Props {
    workspace: ProjectWorkspaceState;
  }

  let { workspace }: Props = $props();

  type GitStatus = {
    linked?: boolean;
    remoteUrl?: string | null;
    branch?: string;
    branches?: string[];
    remoteBranches?: string[];
    changes?: {
      path: string;
      status: string;
      staged: boolean;
      unstaged: boolean;
    }[];
    commits?: { oid: string; message: string; author?: string }[];
  };

  let status = $state<GitStatus | null>(null);
  let diffText = $state("");
  let loading = $state(false);
  let error = $state("");
  let info = $state("");
  let activeTab = $state<string | null>("changes");

  let remoteUrlInput = $state("");
  let branchSelect = $state<string | null>("main");
  let newBranchName = $state("");
  let commitMessage = $state("");
  let suggesting = $state(false);
  let unlinkOpen = $state(false);

  async function callGit(body: Record<string, unknown>) {
    if (loading) return;
    if (
      ["switchBranch", "pull"].includes(String(body.action)) &&
      Object.values(workspace.dirtyIds).some(Boolean)
    ) {
      error =
        "Save and commit your edits before switching branches or pulling.";
      return;
    }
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
        ok?: boolean;
        diff?: string;
        message?: string;
        note?: string;
      };
      if (!res.ok || data.ok === false) {
        error = data.message ?? data.note ?? "Git request failed.";
      } else if (typeof data.diff === "string") {
        diffText = data.diff;
        if (!data.diff) info = "No working tree diff.";
      } else {
        info = data.message ?? data.note ?? "";
        diffText = "";
        if (body.action === "commit") commitMessage = "";
        if (body.action === "createBranch") newBranchName = "";
        await loadStatus();
        if (body.action === "switchBranch" || body.action === "pull") {
          workspace.contents = {};
          await invalidateAll();
        }
      }
    } catch (err) {
      error = err instanceof Error ? err.message : "Network error.";
    } finally {
      loading = false;
    }
  }

  async function loadStatus() {
    const res = await fetch(`/api/git/${workspace.projectId}`);
    const data = (await res.json()) as GitStatus & { message?: string };
    if (!res.ok) throw new Error(data.message ?? "Could not load Git status.");
    status = data;
    if (data.branch) {
      workspace.gitBranch = data.branch;
      branchSelect = data.branch;
    }
  }

  async function suggestCommitMessage() {
    suggesting = true;
    error = "";
    const originalMessage = commitMessage;
    try {
      const response = await fetch(`/api/ai/${workspace.projectId}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          clientRunId: crypto.randomUUID(),
          title: "Commit message suggestion",
          mode: "review",
          editPolicy: "deny",
          prompt:
            "Use git_status and git_diff to inspect the staged changes. Return only a concise Git commit message.",
        }),
      });
      if (!response.ok || !response.body)
        throw new Error("The agent could not suggest a message.");
      let suggestion = "";
      for await (const event of readAgentEvents<{
        type: string;
        text?: string;
        message?: string;
      }>(response.body)) {
        if (event.type === "error") throw new Error(event.message);
        if (event.type === "delta") suggestion += event.text ?? "";
      }
      if (commitMessage === originalMessage) commitMessage = suggestion.trim();
    } catch (err) {
      error =
        err instanceof Error
          ? err.message
          : "The agent could not suggest a message.";
    } finally {
      suggesting = false;
    }
  }

  async function refreshStatus() {
    loading = true;
    error = "";
    try {
      await loadStatus();
    } catch (err) {
      error = err instanceof Error ? err.message : "Could not load Git status.";
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    refreshStatus();
  });
</script>

<section aria-label="Git repository" class={styles.root}>
  <header class={styles.header}>
    <div class={styles.branchBadge}>
      <Badge variant="outline">
        <GitBranch aria-hidden="true" />
        <span>{status?.branch ?? "main"}</span>
      </Badge>
    </div>
    <div class={styles.headerActions}>
      {#if status?.branch}
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={loading}
          onclick={() => callGit({ action: "diff" })}
          title="Show diff"
        >
          <FileDiff aria-hidden="true" />
          <span>Diff</span>
        </Button>
      {/if}
      <Button
        type="button"
        size="icon-xs"
        variant="ghost"
        aria-label="Refresh status"
        disabled={loading}
        onclick={refreshStatus}
      >
        <RefreshCw aria-hidden="true" />
      </Button>
    </div>
  </header>

  <ScrollArea.Root class={styles.scroll}>
    <ScrollArea.Viewport>
      <ScrollArea.Content>
        <div class={styles.body}>
          {#if error}
            <Alert.Root variant="error">
              <Alert.Description>{error}</Alert.Description>
            </Alert.Root>
          {/if}
          {#if info}
            <Alert.Root variant="info">
              <Alert.Description>{info}</Alert.Description>
            </Alert.Root>
          {/if}

          <Tabs.Root bind:value={activeTab}>
            <Tabs.List variant="underline">
              <Tabs.Tab value="changes">
                Changes
                {#if status?.changes?.length}
                  <Badge variant="secondary" size="sm">
                    {status.changes.length}
                  </Badge>
                {/if}
              </Tabs.Tab>
              <Tabs.Tab value="history">
                History
                {#if status?.commits?.length}
                  <Badge variant="secondary" size="sm">
                    {status.commits.length}
                  </Badge>
                {/if}
              </Tabs.Tab>
              <Tabs.Tab value="remote">Remote</Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value="changes">
              <div class={styles.body} style="padding: 0.75rem 0 0">
                {#if workspace.canWrite}
                  <form
                    class={styles.section}
                    onsubmit={(e) => {
                      e.preventDefault();
                      if (!commitMessage.trim()) return;
                      const msg = commitMessage.trim();
                      callGit({ action: "commit", message: msg });
                    }}
                  >
                    <Field.Root>
                      <Field.Label>Commit changes</Field.Label>
                      <Textarea
                        size="sm"
                        bind:value={commitMessage}
                        rows={2}
                        required
                        placeholder="Describe your changes…"
                      />
                    </Field.Root>
                    <Button type="submit" size="sm" {loading}>
                      Commit changes
                    </Button>
                    <Button
                      size="sm"
                      type="button"
                      variant="outline"
                      loading={suggesting}
                      disabled={loading}
                      onclick={suggestCommitMessage}
                    >
                      Suggest message
                    </Button>
                  </form>
                {/if}

                <div class={styles.section}>
                  <div class={styles.sectionTitle}>Working tree</div>
                  {#if status?.changes && status.changes.length > 0}
                    <ul class={styles.list}>
                      {#each status.changes as change (change.path)}
                        <li class={styles.changeRow}>
                          <span class={styles.mono}>{change.path}</span>
                          <Badge variant="secondary" size="sm">
                            {change.status}{change.staged ? " · staged" : ""}
                          </Badge>
                          {#if workspace.canWrite && change.unstaged}
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={loading}
                              onclick={() =>
                                callGit({ action: "stage", path: change.path })}
                            >
                              Stage
                            </Button>
                          {/if}
                          {#if workspace.canWrite && change.staged}
                            <Button
                              size="xs"
                              variant="ghost"
                              disabled={loading}
                              onclick={() =>
                                callGit({
                                  action: "unstage",
                                  path: change.path,
                                })}
                            >
                              Unstage
                            </Button>
                          {/if}
                        </li>
                      {/each}
                    </ul>
                  {:else}
                    <p class={styles.muted}>Working tree clean.</p>
                  {/if}

                  {#if diffText}
                    <pre class={styles.diff}>{diffText}</pre>
                  {/if}
                </div>

                {#if workspace.canWrite}
                  <div class={styles.section}>
                    <div class={styles.sectionTitle}>Branches</div>
                    {#if status?.branches && status.branches.length > 0}
                      <form
                        class={styles.inlineForm}
                        onsubmit={(e) => {
                          e.preventDefault();
                          if (branchSelect) {
                            callGit({
                              action: "switchBranch",
                              branch: branchSelect,
                            });
                          }
                        }}
                      >
                        <Select.Root bind:value={branchSelect}>
                          <Select.Trigger
                            size="sm"
                            aria-label="Switch branch"
                            class={styles.flexOne}
                          >
                            <Select.Value />
                          </Select.Trigger>
                          <Select.Content>
                            {#each status.branches as b (b)}
                              <Select.Item value={b} label={b}>{b}</Select.Item>
                            {/each}
                            {#each status.remoteBranches ?? [] as branch (branch)}
                              <Select.Item
                                value={branch}
                                label={`origin/${branch}`}
                                >origin/{branch}</Select.Item
                              >
                            {/each}
                          </Select.Content>
                        </Select.Root>
                        <Button
                          type="submit"
                          size="sm"
                          variant="outline"
                          disabled={loading}
                        >
                          Checkout
                        </Button>
                      </form>
                    {/if}

                    <form
                      class={styles.inlineForm}
                      onsubmit={(e) => {
                        e.preventDefault();
                        if (!newBranchName.trim()) return;
                        const b = newBranchName.trim();
                        newBranchName = "";
                        callGit({ action: "createBranch", branch: b });
                      }}
                    >
                      <Input
                        size="sm"
                        bind:value={newBranchName}
                        placeholder="New branch name"
                        aria-label="New branch name"
                        class={styles.flexOne}
                      />
                      <Button
                        type="submit"
                        size="sm"
                        variant="outline"
                        disabled={loading}
                      >
                        Create
                      </Button>
                    </form>
                  </div>
                {/if}
              </div>
            </Tabs.Panel>

            <Tabs.Panel value="history">
              <div class={styles.body} style="padding: 0.75rem 0 0">
                {#if status?.commits && status.commits.length > 0}
                  <ol class={styles.list}>
                    {#each status.commits.slice(0, 15) as c (c.oid)}
                      <li class={styles.commitRow}>
                        <div class={styles.commitTop}>
                          <Badge variant="outline" size="sm">
                            {c.oid.slice(0, 7)}
                          </Badge>
                          <span class={styles.commitMsg}>{c.message}</span>
                        </div>
                        {#if c.author}
                          <span class={styles.commitAuthor}>{c.author}</span>
                        {/if}
                      </li>
                    {/each}
                  </ol>
                {:else}
                  <Empty.Root>
                    <Empty.Header>
                      <Empty.Title>No commits yet</Empty.Title>
                      <Empty.Description>
                        Commit changes to start tracking revision history.
                      </Empty.Description>
                    </Empty.Header>
                  </Empty.Root>
                {/if}
              </div>
            </Tabs.Panel>

            <Tabs.Panel value="remote">
              <div class={styles.body} style="padding: 0.75rem 0 0">
                {#if status?.remoteUrl}
                  <div class={styles.section}>
                    <div class={styles.sectionTitle}>Linked repository</div>
                    <div class="{styles.mono} {styles.muted}">
                      {status.remoteUrl}
                    </div>
                    {#if workspace.canWrite}
                      <div class={styles.row}>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={loading}
                          onclick={() => callGit({ action: "fetch" })}
                        >
                          Fetch
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={loading}
                          onclick={() => callGit({ action: "pull" })}
                        >
                          <ArrowDownToLine aria-hidden="true" />
                          <span>Pull</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={loading}
                          onclick={() => callGit({ action: "push" })}
                        >
                          <ArrowUpFromLine aria-hidden="true" />
                          <span>Push</span>
                        </Button>
                        {#if workspace.canManage}
                          <Button
                            size="sm"
                            variant="destructive-outline"
                            disabled={loading}
                            onclick={() => {
                              unlinkOpen = true;
                            }}
                          >
                            <Unlink aria-hidden="true" />
                            <span>Unlink</span>
                          </Button>
                        {/if}
                      </div>
                    {/if}
                  </div>
                {:else if workspace.canManage}
                  <form
                    class={styles.section}
                    onsubmit={(e) => {
                      e.preventDefault();
                      if (!remoteUrlInput.trim()) return;
                      callGit({
                        action: "link",
                        remoteUrl: remoteUrlInput.trim(),
                      });
                    }}
                  >
                    <div class={styles.sectionTitle}>Link a Git remote</div>
                    <p class={styles.muted}>No repository is linked.</p>
                    <Input
                      size="sm"
                      type="url"
                      required
                      bind:value={remoteUrlInput}
                      placeholder="https://github.com/org/repo.git"
                      aria-label="Remote repository URL"
                    />
                    <div class={styles.row}>
                      <Button
                        type="submit"
                        size="sm"
                        variant="outline"
                        disabled={loading}
                      >
                        Link repository
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        href="/settings/connections"
                      >
                        Connect a Git provider
                      </Button>
                    </div>
                  </form>
                {/if}
              </div>
            </Tabs.Panel>
          </Tabs.Root>
        </div>
      </ScrollArea.Content>
    </ScrollArea.Viewport>
    <ScrollArea.Scrollbar orientation="vertical" />
  </ScrollArea.Root>
</section>

<AlertDialog.Root bind:open={unlinkOpen}>
  <AlertDialog.Backdrop />
  <AlertDialog.Content>
    <AlertDialog.Header>
      <AlertDialog.Title>Unlink repository?</AlertDialog.Title>
      <AlertDialog.Description>
        This disconnects the remote. Your local branches and commits stay in
        this project.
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
        onclick={() => {
          unlinkOpen = false;
          callGit({ action: "unlink" });
        }}
      >
        Unlink repository
      </Button>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
