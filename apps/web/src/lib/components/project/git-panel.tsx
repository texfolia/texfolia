import {
  useMutation,
  type UseMutationResult,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  FileDiff,
  GitBranch,
  RefreshCw,
  Trash2,
  Unlink,
} from "lucide-react";
import { type FormEvent, useState } from "react";

import * as Alert from "#lib/components/ui/alert.tsx";
import { Badge, CountBadge } from "#lib/components/ui/badge.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import { ConfirmDialog } from "#lib/components/ui/confirm-dialog.tsx";
import * as Empty from "#lib/components/ui/empty.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { OptionSelect } from "#lib/components/ui/option-select.tsx";
import * as ScrollArea from "#lib/components/ui/scroll-area.tsx";
import * as Tabs from "#lib/components/ui/tabs.tsx";
import { Textarea } from "#lib/components/ui/textarea.tsx";
import { suggestCommitMessage } from "#lib/projects/agent-chat.ts";
import { saveProject } from "#lib/projects/build.ts";
import { changeGit, gitStatusQuery } from "#lib/projects/git.functions.ts";
import { useProject, useWorkspace } from "#lib/projects/workspace-context.ts";
import { RequestError, requestErrorMessage } from "#lib/request-error.ts";
import { useLastShown } from "#lib/use-last-shown.ts";

import styles from "./git-panel.module.css";

type GitOperation = Omit<Parameters<typeof changeGit>[0]["data"], "projectId">;
type GitResult = Awaited<ReturnType<typeof changeGit>>;
type GitStatus = Awaited<
  ReturnType<NonNullable<ReturnType<typeof gitStatusQuery>["queryFn"]>>
>;

function useGit() {
  const workspace = useWorkspace();
  const { projectId } = workspace;
  const queryClient = useQueryClient();
  const status = useQuery(gitStatusQuery(projectId));
  const operation = useMutation({
    mutationFn: async (data: GitOperation) => {
      // Git works on the live text, so it has to include the latest edits.
      if (!(await saveProject(workspace)))
        throw new RequestError(409, workspace.state.statusText);
      const result = await changeGit({ data: { projectId, ...data } });
      if (!result.ok && !("unmerged" in result))
        throw new RequestError(422, result.message ?? "Git request failed.");
      return result;
    },
    onSettled: async (_result, _error, { action }) => {
      if (action !== "diff")
        await queryClient.invalidateQueries(gitStatusQuery(projectId));
    },
  });
  return { status, operation };
}

export function GitPanel() {
  const { status, operation } = useGit();
  const canManage = useProject((project) => project.canManage);
  const canWrite = useProject((project) => project.canWrite);
  const running = operation.isPending ? operation.variables : null;
  const run: GitFormProps["run"] = (data, onSuccess) => {
    if (!running) operation.mutate(data, { onSuccess });
  };

  const { projectId } = useWorkspace();
  const suggestion = useMutation({
    mutationFn: () => suggestCommitMessage(projectId),
  });

  const knownBranch = useProject((project) => project.gitBranch);
  const { changes = [], commits = [] } = status.data ?? {};
  const branch = status.data?.branch ?? knownBranch ?? "main";
  const { data: result, error } = operation;
  const diff = result && "diff" in result ? result.diff : undefined;
  const notice =
    result?.ok &&
    (diff === ""
      ? "No working tree diff."
      : ["message" in result && result.message, "note" in result && result.note]
          .filter(Boolean)
          .join(" "));
  const problem = error
    ? requestErrorMessage(error, "Network error.")
    : status.error
      ? requestErrorMessage(status.error, "Could not load Git status.")
      : suggestion.error?.message;

  return (
    <section aria-label="Git repository" className={styles.root}>
      <header className={styles.header}>
        <div className={styles.branchBadge}>
          <Badge variant="outline">
            <GitBranch aria-hidden="true" />
            <span>{branch}</span>
          </Badge>
        </div>
        <div className={styles.headerActions}>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={!status.data || Boolean(running)}
            loading={running?.action === "diff"}
            onClick={() => run({ action: "diff" })}
            title="Show diff"
          >
            <FileDiff aria-hidden="true" />
            <span>Diff</span>
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="Refresh status"
            disabled={Boolean(running) || status.isFetching}
            onClick={() => void status.refetch()}
          >
            <RefreshCw aria-hidden="true" />
          </Button>
        </div>
      </header>

      <ScrollArea.Root className={styles.scroll}>
        <ScrollArea.Viewport>
          <ScrollArea.Content>
            <div className={styles.body}>
              <Tabs.Root defaultValue="changes">
                <Tabs.List variant="underline">
                  <Tabs.Tab value="changes" className="px-2">
                    Changes
                    <CountBadge count={changes.length} />
                  </Tabs.Tab>
                  <Tabs.Tab value="history" className="px-2">
                    History
                    <CountBadge count={commits.length} />
                  </Tabs.Tab>
                  <Tabs.Tab value="remote" className="px-2">
                    Remote
                  </Tabs.Tab>
                </Tabs.List>

                <Tabs.Panel value="changes" className="pt-3">
                  <div className="flex flex-col gap-3">
                    {status.data?.merge && (
                      <Merge
                        conflicts={status.data.merge.paths}
                        canWrite={canWrite}
                        running={running}
                        run={run}
                      />
                    )}
                    {canWrite && (
                      <CommitForm
                        running={running}
                        run={run}
                        suggestion={suggestion}
                      />
                    )}
                    {/* The list can be any length, so nothing goes below it yet. */}
                    {status.isPending ? (
                      <div className={styles.section}>
                        <div className={`${styles.sectionTitle} leading-6`}>
                          Working tree
                        </div>
                        <p className={styles.muted} role="status">
                          Loading…
                        </p>
                      </div>
                    ) : (
                      <div className={styles.section}>
                        <Changes
                          changes={changes}
                          canWrite={canWrite}
                          running={running}
                          run={run}
                        />
                        {diff && <pre className={styles.diff}>{diff}</pre>}
                      </div>
                    )}
                    {canWrite && !status.isPending && (
                      <Branches
                        status={status.data}
                        running={running}
                        run={run}
                      />
                    )}
                  </div>
                </Tabs.Panel>

                <Tabs.Panel value="history" className="pt-3">
                  <History commits={commits} />
                </Tabs.Panel>

                <Tabs.Panel value="remote" className="pt-3">
                  {status.data?.remoteUrl ? (
                    <LinkedRemote
                      url={status.data.remoteUrl}
                      running={running}
                      run={run}
                    />
                  ) : (
                    canManage && <LinkForm running={running} run={run} />
                  )}
                </Tabs.Panel>
              </Tabs.Root>
            </div>
          </ScrollArea.Content>
        </ScrollArea.Viewport>
        <ScrollArea.Scrollbar orientation="vertical" />
      </ScrollArea.Root>

      {/* At the end, so that an answer does not move the button it is for. */}
      {(problem || notice) && (
        <div className="shrink-0 border-t p-3">
          <Alert.Notice variant={problem ? "error" : "info"}>
            {problem || notice}
          </Alert.Notice>
        </div>
      )}
    </section>
  );
}

interface GitFormProps {
  /** The operation in progress, which has to finish before the next. */
  running: GitOperation | null;
  run: (
    operation: GitOperation,
    onSuccess?: (result: GitResult) => void,
  ) => void;
}

function Merge({
  conflicts,
  canWrite,
  running,
  run,
}: GitFormProps & { conflicts: string[]; canWrite: boolean }) {
  const [isAborting, setIsAborting] = useState(false);
  return (
    <div className={styles.section}>
      <div className={styles.sectionTitle}>Merge in progress</div>
      <p className={styles.muted}>
        {conflicts.length > 0
          ? "Resolve the conflict markers in these files, stage them, then commit."
          : "Every conflict is resolved. Commit to finish the merge."}
      </p>
      {conflicts.length > 0 && (
        <ul className={styles.list} aria-label="Conflicted files">
          {conflicts.map((path) => (
            <li key={path} className={styles.mono}>
              {path}
            </li>
          ))}
        </ul>
      )}
      {canWrite && (
        <Button
          size="sm"
          variant="destructive-outline"
          disabled={Boolean(running)}
          loading={running?.action === "abortMerge"}
          onClick={() => setIsAborting(true)}
        >
          Abort merge
        </Button>
      )}
      <ConfirmDialog
        open={isAborting}
        onOpenChange={setIsAborting}
        title="Abort this merge?"
        description="The files that the pull changed return to how they were before it, without the edits that anyone made to them since. Other files keep their edits."
        action="Abort merge"
        onConfirm={() => run({ action: "abortMerge" })}
      />
    </div>
  );
}

function CommitForm({
  running,
  run,
  suggestion,
}: GitFormProps & { suggestion: UseMutationResult<string, Error, void> }) {
  const [message, setMessage] = useState("");

  function suggest() {
    suggestion.mutate(undefined, {
      onSuccess: (suggested) =>
        // What was typed while waiting is not replaced.
        setMessage((current) => (current === message ? suggested : current)),
    });
  }

  function commit(event: FormEvent) {
    event.preventDefault();
    if (message.trim())
      run({ action: "commit", message: message.trim() }, () => setMessage(""));
  }

  return (
    <form className={styles.section} onSubmit={commit}>
      <Field.Root>
        <Field.Label>Commit changes</Field.Label>
        <Textarea
          size="sm"
          value={message}
          onValueChange={setMessage}
          rows={2}
          required
          placeholder="Describe your changes…"
        />
      </Field.Root>
      <Button
        type="submit"
        size="sm"
        disabled={Boolean(running)}
        loading={running?.action === "commit"}
      >
        Commit changes
      </Button>
      <Button
        size="sm"
        type="button"
        variant="outline"
        loading={suggestion.isPending}
        disabled={Boolean(running)}
        onClick={suggest}
      >
        Suggest message
      </Button>
    </form>
  );
}

function Changes({
  changes,
  canWrite,
  running,
  run,
}: GitFormProps & {
  changes: NonNullable<GitStatus["changes"]>;
  canWrite: boolean;
}) {
  const paths = changes.flatMap(({ path, unstaged }) =>
    unstaged ? [path] : [],
  );
  const isRunning = (action: "stage" | "unstage", path: string) =>
    running?.action === action && running.path === path;
  return (
    <>
      <div className="flex min-h-6 items-center justify-between gap-2">
        <div className={styles.sectionTitle}>Working tree</div>
        {canWrite && paths.length > 1 && (
          <Button
            size="xs"
            variant="outline"
            disabled={Boolean(running)}
            loading={running?.paths !== undefined}
            onClick={() => run({ action: "stage", paths })}
          >
            Stage all
          </Button>
        )}
      </div>
      {changes.length === 0 ? (
        <p className={styles.muted}>Working tree clean.</p>
      ) : (
        <ul className={styles.list}>
          {changes.map(({ path, status, staged, unstaged }) => (
            <li key={path} className={styles.changeRow}>
              <span className={styles.mono}>{path}</span>
              <Badge variant="secondary" size="sm">
                {staged ? `${status} · staged` : status}
              </Badge>
              {canWrite && unstaged && (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={Boolean(running)}
                  loading={isRunning("stage", path)}
                  onClick={() => run({ action: "stage", path })}
                >
                  Stage
                </Button>
              )}
              {canWrite && staged && (
                <Button
                  size="xs"
                  variant="ghost"
                  disabled={Boolean(running)}
                  loading={isRunning("unstage", path)}
                  onClick={() => run({ action: "unstage", path })}
                >
                  Unstage
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Branches({
  status,
  running,
  run,
}: GitFormProps & { status?: GitStatus }) {
  const { branch = "main", branches = [], remoteBranches = [] } = status ?? {};
  const [chosen, setChosen] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{
    name: string;
    unmerged: boolean;
  } | null>(null);
  const shownDeleting = useLastShown(deleting);
  const selected = chosen ?? branch;

  function remove({ name, unmerged }: NonNullable<typeof deleting>) {
    run({ action: "deleteBranch", branch: name, force: unmerged }, (result) => {
      if ("unmerged" in result) setDeleting({ name, unmerged: true });
      else setChosen(null);
    });
  }

  function checkout(event: FormEvent) {
    event.preventDefault();
    run({ action: "switchBranch", branch: selected }, () => setChosen(null));
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("branch")).trim();
    if (name)
      run({ action: "createBranch", branch: name }, () => {
        form.reset();
        setChosen(null);
      });
  }

  return (
    <div className={styles.section}>
      <div className={styles.sectionTitle}>Branches</div>
      {branches.length > 0 && (
        <form className={styles.inlineForm} onSubmit={checkout}>
          <OptionSelect
            size="sm"
            aria-label="Switch branch"
            className={styles.flexOne}
            options={[
              ...branches.map((name) => ({ value: name, label: name })),
              ...remoteBranches.map((name) => ({
                value: name,
                label: `origin/${name}`,
              })),
            ]}
            value={selected}
            onValueChange={setChosen}
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={Boolean(running)}
            loading={running?.action === "switchBranch"}
          >
            Checkout
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={`Delete branch ${selected}`}
            disabled={
              Boolean(running) ||
              selected === branch ||
              !branches.includes(selected)
            }
            loading={running?.action === "deleteBranch"}
            onClick={() => setDeleting({ name: selected, unmerged: false })}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </form>
      )}
      <form className={styles.inlineForm} onSubmit={create}>
        <Input
          name="branch"
          size="sm"
          placeholder="New branch name"
          aria-label="New branch name"
          className={styles.flexOne}
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={Boolean(running)}
          loading={running?.action === "createBranch"}
        >
          Create
        </Button>
      </form>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={
          shownDeleting?.unmerged
            ? `${shownDeleting.name} is not merged`
            : `Delete ${shownDeleting?.name ?? "branch"}?`
        }
        description={
          shownDeleting?.unmerged
            ? "It has commits that are on no other branch. Deleting it loses them."
            : "This deletes the branch from this project. The remote keeps its copy."
        }
        action={shownDeleting?.unmerged ? "Delete anyway" : "Delete branch"}
        onConfirm={() => deleting && remove(deleting)}
      />
    </div>
  );
}

function History({ commits }: { commits: NonNullable<GitStatus["commits"]> }) {
  if (commits.length === 0)
    return (
      <Empty.Root>
        <Empty.Header>
          <Empty.Title>No commits yet</Empty.Title>
          <Empty.Description>
            Commit changes to start tracking revision history.
          </Empty.Description>
        </Empty.Header>
      </Empty.Root>
    );
  return (
    <ol className={styles.list}>
      {commits.map(({ oid, message, author }) => (
        <li key={oid} className={styles.commitRow}>
          <div className={styles.commitTop}>
            <Badge variant="outline" size="sm">
              {oid.slice(0, 7)}
            </Badge>
            <span className={styles.commitMsg}>{message}</span>
          </div>
          {author && <span className={styles.commitAuthor}>{author}</span>}
        </li>
      ))}
    </ol>
  );
}

function LinkedRemote({ url, running, run }: GitFormProps & { url: string }) {
  const canManage = useProject((project) => project.canManage);
  const canWrite = useProject((project) => project.canWrite);
  const [isUnlinking, setIsUnlinking] = useState(false);

  return (
    <div className={styles.section}>
      <div className={styles.sectionTitle}>Linked repository</div>
      <div className={`${styles.mono} ${styles.muted}`}>{url}</div>
      {canWrite && (
        <div className={styles.row}>
          <Button
            size="sm"
            variant="outline"
            disabled={Boolean(running)}
            loading={running?.action === "fetch"}
            onClick={() => run({ action: "fetch" })}
          >
            Fetch
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={Boolean(running)}
            loading={running?.action === "pull"}
            onClick={() => run({ action: "pull" })}
          >
            <ArrowDownToLine aria-hidden="true" />
            <span>Pull</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={Boolean(running)}
            loading={running?.action === "push"}
            onClick={() => run({ action: "push" })}
          >
            <ArrowUpFromLine aria-hidden="true" />
            <span>Push</span>
          </Button>
          {canManage && (
            <Button
              size="sm"
              variant="destructive-outline"
              disabled={Boolean(running)}
              loading={running?.action === "unlink"}
              onClick={() => setIsUnlinking(true)}
            >
              <Unlink aria-hidden="true" />
              <span>Unlink</span>
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={isUnlinking}
        onOpenChange={setIsUnlinking}
        title="Unlink repository?"
        description="This disconnects the remote. Your local branches and commits stay in this project."
        action="Unlink repository"
        onConfirm={() => run({ action: "unlink" })}
      />
    </div>
  );
}

function LinkForm({ running, run }: GitFormProps) {
  function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const remoteUrl = String(new FormData(event.currentTarget).get("url"));
    if (remoteUrl.trim()) run({ action: "link", remoteUrl: remoteUrl.trim() });
  }
  return (
    <form className={styles.section} onSubmit={link}>
      <div className={styles.sectionTitle}>Link a Git remote</div>
      <p className={styles.muted}>No repository is linked.</p>
      <Input
        name="url"
        size="sm"
        type="url"
        required
        placeholder="https://github.com/org/repo.git"
        aria-label="Remote repository URL"
      />
      <div className={styles.row}>
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={Boolean(running)}
          loading={running?.action === "link"}
        >
          Link repository
        </Button>
        <Button
          size="sm"
          variant="ghost"
          render={<Link to="/settings/connections" />}
        >
          Connect a Git provider
        </Button>
      </div>
    </form>
  );
}
