import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/react/collapsible";
import { Textarea } from "@ui-sdk/react/textarea";
import { cn } from "cn";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  EllipsisVertical,
  FileDiff,
  GitBranch,
  History as HistoryIcon,
  Plus,
  RefreshCw,
  Sparkles,
  SquareDot,
  SquareMinus,
  SquarePlus,
  TriangleAlert,
} from "lucide-react";
import { type FormEvent, type ReactNode, useState } from "react";

import { ConfirmDialog } from "#components/confirm-dialog.tsx";
import { Badge } from "#components/ui/badge.tsx";
import { Button } from "#components/ui/button.tsx";
import { Checkbox } from "#components/ui/checkbox.tsx";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "#components/ui/command.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "#components/ui/dialog.tsx";
import {} from "#components/ui/dialog.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu.tsx";
import { Field, FieldLabel } from "#components/ui/field.tsx";
import { Input } from "#components/ui/input.tsx";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "#components/ui/popover.tsx";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "#components/ui/tabs.tsx";
import { suggestCommitMessage } from "#lib/projects/agent-chat.ts";
import { saveProject } from "#lib/projects/build.ts";
import { changeGit, gitStatusQuery } from "#lib/projects/git.functions.ts";
import { useProject, useWorkspace } from "#lib/projects/workspace-context.ts";
import { RequestError, requestErrorMessage } from "#lib/request-error.ts";
import { useLastShown } from "#lib/use-last-shown.ts";

type GitOperation = Omit<Parameters<typeof changeGit>[0]["data"], "projectId">;
type GitResult = Awaited<ReturnType<typeof changeGit>>;
type GitStatus = Awaited<
  ReturnType<NonNullable<ReturnType<typeof gitStatusQuery>["queryFn"]>>
>;
type Change = GitStatus["changes"][number];

interface GitActions {
  /** The operation in progress, which has to finish before the next. */
  running: GitOperation | null;
  run: (
    operation: GitOperation,
    onSuccess?: (result: GitResult) => void,
  ) => void;
}

function useGit() {
  const workspace = useWorkspace();
  const { projectId } = workspace;
  const queryClient = useQueryClient();
  const status = useQuery(gitStatusQuery(projectId));
  const mutationKey = ["git", projectId];
  const operation = useMutation({
    mutationKey,
    // One at a time, in the order they were asked for.
    scope: { id: mutationKey.join(":") },
    mutationFn: async (data: GitOperation) => {
      // Git works on the live text, so it has to include the latest edits.
      if (!(await saveProject(workspace)))
        throw new RequestError(409, workspace.state.statusText);
      const result = await changeGit({ data: { projectId, ...data } });
      if (!result.ok && !("unmerged" in result))
        throw new RequestError(422, result.message ?? "Git request failed.");
      return result;
    },
    onSettled: () => queryClient.invalidateQueries(gitStatusQuery(projectId)),
  });
  const pending = useMutationState({
    filters: { mutationKey, status: "pending" },
    select: ({ state }) => state.variables as GitOperation,
  });
  return { status, operation, pending };
}

const isStaging = ({ action }: GitOperation) =>
  action === "stage" || action === "unstage";

/** The changes as they will be once what is `pending` is done. */
function withPending(changes: Change[], pending: GitOperation[]) {
  return changes.map((change) => {
    const last = pending.findLast(
      (operation) =>
        isStaging(operation) && operation.paths?.includes(change.path),
    );
    if (!last) return change;
    const staged = last.action === "stage";
    return { ...change, staged, unstaged: !staged };
  });
}

export function GitPanel() {
  const { status: query, operation, pending } = useGit();
  const canWrite = useProject((project) => project.canWrite);
  const [tab, setTab] = useState("changes");
  const running = pending.at(-1) ?? null;
  const run: GitActions["run"] = (data, onSuccess) => {
    // Staging one file after another does not wait for the one before.
    if (pending.length === 0 || (isStaging(data) && pending.every(isStaging)))
      operation.mutate(data, { onSuccess });
  };
  const status = query.data && {
    ...query.data,
    changes: withPending(query.data.changes, pending),
  };

  const { data: result } = operation;
  const cause = operation.error ?? query.error;
  const problem = cause && requestErrorMessage(cause, "Git request failed.");
  const notice =
    result?.ok && [result.message, result.note].filter(Boolean).join(" ");
  const { changes = [], commits = [] } = status ?? {};

  return (
    <section
      aria-label="Git repository"
      className="bg-background flex h-full min-h-0 flex-col text-sm"
    >
      <Tabs
        value={tab}
        onValueChange={(next) => next && setTab(next)}
        className="min-h-0 flex-1 gap-0"
      >
        <TabsList className="bg-sidebar grid h-8 w-full shrink-0 grid-cols-2 rounded-none p-0">
          <GitTab value="changes" className="border-e-border">
            Changes
            {changes.length > 0 && ` (${changes.length})`}
          </GitTab>
          <GitTab value="history">History</GitTab>
        </TabsList>

        <TabsContent value="changes" className="flex min-h-0 flex-col">
          <ChangesHeader
            status={status}
            refresh={() => void query.refetch()}
            refreshing={query.isFetching}
            running={running}
            run={run}
          />
          <div className="min-h-0 flex-1 overflow-y-auto py-1">
            {status ? (
              <ChangeList status={status} run={run} />
            ) : (
              query.isPending && (
                <p
                  className="text-muted-foreground px-3 py-2 text-xs"
                  role="status"
                >
                  Loading changes…
                </p>
              )
            )}
          </div>
          {/* Above the controls, so that an answer does not move them. */}
          {(problem || notice) && (
            <p
              role={problem ? "alert" : "status"}
              className={cn(
                "shrink-0 border-t px-3 py-2 text-xs",
                problem ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {problem || notice}
            </p>
          )}
          <BranchBar status={status} running={running} run={run} />
          {canWrite && (
            <CommitForm status={status} running={running} run={run} />
          )}
          {commits[0] && (
            <div className="flex h-8 shrink-0 items-center gap-1 border-t ps-3 pe-1">
              <span
                className="text-muted-foreground min-w-0 flex-1 truncate text-xs"
                title={commits[0].message}
              >
                {subjectOf(commits[0].message)}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Show history"
                title="Show history"
                onClick={() => setTab("history")}
              >
                <HistoryIcon aria-hidden="true" />
              </Button>
            </div>
          )}
        </TabsContent>

        <TabsContent value="history" className="min-h-0 overflow-y-auto">
          <History commits={commits} />
        </TabsContent>
      </Tabs>
    </section>
  );
}

function GitTab({
  value,
  className,
  children,
}: {
  value: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <TabsTrigger
      value={value}
      className={cn(
        "border-b-border aria-selected:bg-background h-full rounded-none border-0 border-e border-b border-e-transparent text-[0.8125rem] font-normal shadow-none! aria-selected:border-b-transparent",
        className,
      )}
    >
      {children}
    </TabsTrigger>
  );
}

/** A button for the likely choice, and a menu with every choice. */
function SplitButton({
  label,
  menuLabel,
  icon,
  disabled,
  loading,
  onClick,
  children,
}: {
  label: string;
  menuLabel: string;
  icon?: ReactNode;
  disabled: boolean;
  loading: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex shrink-0">
      <Button
        variant="outline"
        size="xs"
        className="rounded-e-none"
        disabled={disabled}
        loading={loading}
        onClick={onClick}
      >
        {icon}
        {label}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={menuLabel}
          disabled={disabled}
          className="rounded-s-none border-s-0"
          render={<Button variant="outline" size="icon-xs" />}
        >
          <ChevronDown aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">{children}</DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function ChangesHeader({
  status,
  refresh,
  refreshing,
  running,
  run,
}: GitActions & {
  status?: GitStatus;
  refresh: () => void;
  refreshing: boolean;
}) {
  const workspace = useWorkspace();
  const canWrite = useProject((project) => project.canWrite);
  const canManage = useProject((project) => project.canManage);
  const [dialog, setDialog] = useState<"link" | "unlink" | "abort">();
  const { changes = [], remoteUrl, merge } = status ?? {};
  const unstaged = pathsOf(changes, "unstaged");
  const staged = pathsOf(changes, "staged");
  const stageAll = () => run({ action: "stage", paths: unstaged });
  const unstageAll = () => run({ action: "unstage", paths: staged });
  const close = (open: boolean) => !open && setDialog(undefined);

  return (
    <div className="flex h-9 shrink-0 items-center gap-1 border-b px-1.5">
      <Button
        variant="ghost"
        size="xs"
        disabled={changes.length === 0}
        onClick={() => workspace.openDiff()}
      >
        <FileDiff aria-hidden="true" />
        View Diff
      </Button>
      <span className="flex-1" />
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="Git options"
          render={<Button variant="ghost" size="icon-xs" />}
        >
          <EllipsisVertical aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            value="refresh"
            disabled={refreshing}
            onSelect={refresh}
          >
            Refresh
          </DropdownMenuItem>
          {canWrite && merge && (
            <DropdownMenuItem
              value="abort"
              variant="destructive"
              onSelect={() => setDialog("abort")}
            >
              Abort merge…
            </DropdownMenuItem>
          )}
          {canManage && (
            <>
              <DropdownMenuSeparator />
              {remoteUrl ? (
                <DropdownMenuItem
                  value="unlink"
                  variant="destructive"
                  onSelect={() => setDialog("unlink")}
                >
                  Unlink repository…
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  value="link"
                  onSelect={() => setDialog("link")}
                >
                  Link a repository…
                </DropdownMenuItem>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {canWrite && (
        <SplitButton
          label={
            unstaged.length || !staged.length ? "Stage All" : "Unstage All"
          }
          menuLabel="Staging options"
          disabled={changes.length === 0 || Boolean(running)}
          loading={
            (running?.action === "stage" || running?.action === "unstage") &&
            running.paths !== undefined &&
            running.paths.length > 1
          }
          onClick={unstaged.length ? stageAll : unstageAll}
        >
          <DropdownMenuItem
            value="stage"
            disabled={unstaged.length === 0}
            onSelect={stageAll}
          >
            Stage All
          </DropdownMenuItem>
          <DropdownMenuItem
            value="unstage"
            disabled={staged.length === 0 || Boolean(merge)}
            onSelect={unstageAll}
          >
            Unstage All
          </DropdownMenuItem>
        </SplitButton>
      )}
      <LinkDialog
        open={dialog === "link"}
        onOpenChange={close}
        running={running}
        run={run}
      />
      <ConfirmDialog
        open={dialog === "unlink"}
        onOpenChange={close}
        title="Unlink repository?"
        description="This disconnects the remote. Your local branches and commits stay in this project."
        action="Unlink repository"
        onConfirm={() => run({ action: "unlink" })}
      />
      <ConfirmDialog
        open={dialog === "abort"}
        onOpenChange={close}
        title="Abort this merge?"
        description="The files that the pull changed return to how they were before it, without the edits that anyone made to them since. Other files keep their edits."
        action="Abort merge"
        onConfirm={() => run({ action: "abortMerge" })}
      />
    </div>
  );
}

const pathsOf = (changes: Change[], state: "staged" | "unstaged") =>
  changes.flatMap((change) => (change[state] ? [change.path] : []));

function ChangeList({
  status: { changes, merge },
  run,
}: Pick<GitActions, "run"> & { status: GitStatus }) {
  if (changes.length === 0 && !merge)
    return (
      <p className="text-muted-foreground grid h-full place-items-center px-4 text-center text-xs">
        No changes
      </p>
    );
  const conflicts = new Set(merge?.paths);
  const known = new Set(changes.map(({ path }) => path));
  const conflicted = [...conflicts].map(
    (path): Change =>
      changes.find((change) => change.path === path) ?? {
        path,
        staged: false,
        unstaged: true,
        status: "modified",
      },
  );
  const rest = changes.filter(({ path }) => !conflicts.has(path));
  const sections = [
    { title: "Conflicts", entries: conflicted },
    { title: "Tracked", entries: rest.filter((c) => c.status !== "added") },
    { title: "Untracked", entries: rest.filter((c) => c.status === "added") },
  ];
  return (
    <>
      {merge && (
        <p className="text-muted-foreground px-3 py-1.5 text-xs">
          {conflicts.size > 0
            ? "Resolve the conflicts, stage the files, then commit."
            : "Conflicts resolved. Commit to finish the merge."}
        </p>
      )}
      {sections.map(
        ({ title, entries }) =>
          entries.length > 0 && (
            <ChangeSection
              key={title}
              title={title}
              entries={entries}
              conflicted={title === "Conflicts"}
              isMerging={Boolean(merge)}
              known={known}
              run={run}
            />
          ),
      )}
    </>
  );
}

function checkedState(changes: Change[]) {
  if (changes.every(({ staged, unstaged }) => staged && !unstaged)) return true;
  return changes.some(({ staged }) => staged) ? "indeterminate" : false;
}

function StageCheckbox({
  label,
  changes,
  isMerging,
  run,
}: Pick<GitActions, "run"> & {
  label: string;
  changes: Change[];
  isMerging: boolean;
}) {
  const checked = checkedState(changes);
  return (
    <Checkbox
      aria-label={label}
      checked={checked}
      // Git keeps every side of a merge in its index until the commit.
      disabled={isMerging && checked === true}
      className="after:-inset-1.5"
      onCheckedChange={() =>
        run(
          checked === true
            ? { action: "unstage", paths: pathsOf(changes, "staged") }
            : { action: "stage", paths: pathsOf(changes, "unstaged") },
        )
      }
    />
  );
}

function ChangeSection({
  title,
  entries,
  conflicted,
  isMerging,
  known,
  run,
}: Pick<GitActions, "run"> & {
  title: string;
  entries: Change[];
  conflicted: boolean;
  isMerging: boolean;
  known: ReadonlySet<string>;
}) {
  const workspace = useWorkspace();
  const canWrite = useProject((project) => project.canWrite);
  return (
    <Collapsible defaultOpen>
      <div className="flex h-7 items-center gap-2 ps-1.5 pe-3">
        <CollapsibleTrigger className="group/section text-muted-foreground focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-1 rounded-sm text-xs outline-none focus-visible:ring-2">
          <ChevronRight
            aria-hidden="true"
            className="size-3.5 transition-transform group-aria-expanded/section:rotate-90"
          />
          {title}
          {entries.length > 0 && (
            <Badge variant="secondary">{entries.length}</Badge>
          )}
        </CollapsibleTrigger>
        {canWrite && (
          <StageCheckbox
            label={`Stage ${title.toLowerCase()} files`}
            changes={entries}
            isMerging={isMerging}
            run={run}
          />
        )}
      </div>
      <CollapsiblePanel>
        <ul aria-label={`${title} files`}>
          {entries.map((change) => {
            const { path } = change;
            const folder = path.slice(0, path.lastIndexOf("/") + 1);
            return (
              <li
                key={path}
                className="hover:bg-muted/50 flex h-7 items-center gap-2 pe-3"
              >
                <button
                  type="button"
                  title={path}
                  className="focus-visible:ring-ring flex h-full min-w-0 flex-1 items-center gap-1.5 ps-3 text-start text-[0.8125rem] outline-none focus-visible:ring-2 focus-visible:ring-inset"
                  onClick={() =>
                    conflicted || !known.has(path)
                      ? workspace.revealSource(path, 1)
                      : workspace.openDiff(path)
                  }
                >
                  <StatusIcon
                    status={conflicted ? "conflicted" : change.status}
                  />
                  <span className="max-w-full shrink-0 truncate">
                    {path.slice(folder.length)}
                  </span>
                  {folder && (
                    <span className="text-muted-foreground min-w-0 truncate text-xs">
                      {folder.slice(0, -1)}
                    </span>
                  )}
                </button>
                {canWrite && (
                  <StageCheckbox
                    label={`Stage ${path}`}
                    changes={[change]}
                    isMerging={isMerging}
                    run={run}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  );
}

const statusIcons: Record<
  string,
  { Icon: typeof SquareDot; className: string }
> = {
  added: { Icon: SquarePlus, className: "text-success" },
  modified: { Icon: SquareDot, className: "text-warning" },
  deleted: { Icon: SquareMinus, className: "text-destructive" },
  conflicted: { Icon: TriangleAlert, className: "text-warning" },
};

function StatusIcon({ status }: { status: string }) {
  const { Icon, className } = statusIcons[status] ?? statusIcons.modified!;
  return (
    <>
      <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", className)} />
      <span className="sr-only">{status}</span>
    </>
  );
}

function BranchBar({
  status,
  running,
  run,
}: GitActions & { status?: GitStatus }) {
  const project = useProject();
  const { canWrite, canManage } = project;
  const branch = status?.branch ?? project.gitBranch ?? "main";
  const [isLinking, setIsLinking] = useState(false);
  return (
    <div className="flex h-9 shrink-0 items-center gap-1 border-t px-1.5">
      <BranchPicker
        branch={branch}
        status={status}
        running={running}
        run={run}
      />
      <span className="flex-1" />
      {canWrite && status?.remoteUrl && (
        <RemoteButton status={status} running={running} run={run} />
      )}
      {canManage && status && !status.remoteUrl && (
        <Button variant="outline" size="xs" onClick={() => setIsLinking(true)}>
          Link repository
        </Button>
      )}
      <LinkDialog
        open={isLinking}
        onOpenChange={setIsLinking}
        running={running}
        run={run}
      />
    </div>
  );
}

function RemoteButton({
  status: { sync, remoteUrl },
  running,
  run,
}: GitActions & { status: GitStatus }) {
  const count = (of?: number) => (of ? ` (${of})` : "");
  const next = !sync
    ? { action: "push" as const, label: "Publish", Icon: ArrowUp }
    : sync.behind
      ? {
          action: "pull" as const,
          label: `Pull${count(sync.behind)}`,
          Icon: ArrowDown,
        }
      : sync.ahead
        ? {
            action: "push" as const,
            label: `Push${count(sync.ahead)}`,
            Icon: ArrowUp,
          }
        : { action: "fetch" as const, label: "Fetch", Icon: RefreshCw };
  const action = running?.action;
  return (
    <SplitButton
      label={next.label}
      menuLabel={`Actions for ${remoteUrl}`}
      icon={<next.Icon aria-hidden="true" />}
      disabled={Boolean(running)}
      loading={action === "fetch" || action === "pull" || action === "push"}
      onClick={() => run({ action: next.action })}
    >
      <DropdownMenuItem value="fetch" onSelect={() => run({ action: "fetch" })}>
        Fetch
      </DropdownMenuItem>
      <DropdownMenuItem value="pull" onSelect={() => run({ action: "pull" })}>
        Pull
      </DropdownMenuItem>
      <DropdownMenuItem value="push" onSelect={() => run({ action: "push" })}>
        Push
      </DropdownMenuItem>
    </SplitButton>
  );
}

function BranchPicker({
  branch,
  status,
  running,
  run,
}: GitActions & { branch: string; status?: GitStatus }) {
  const canWrite = useProject((project) => project.canWrite);
  const { branches = [], remoteBranches = [] } = status ?? {};
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{
    name: string;
    unmerged: boolean;
  } | null>(null);
  const shownDeleting = useLastShown(deleting);
  const typed = query.trim().replace(/\s+/g, "-");
  const isNew =
    typed && !branches.includes(typed) && !remoteBranches.includes(typed);
  const deletable =
    highlighted !== branch && branches.includes(highlighted ?? "")
      ? highlighted
      : null;

  function choose(operation: GitOperation) {
    setOpen(false);
    setQuery("");
    run(operation);
  }

  function remove({ name, unmerged }: NonNullable<typeof deleting>) {
    run({ action: "deleteBranch", branch: name, force: unmerged }, (result) => {
      if ("unmerged" in result) setDeleting({ name, unmerged: true });
    });
  }

  const busy =
    running?.action === "switchBranch" || running?.action === "createBranch";
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          aria-label={`Switch branch, ${branch}`}
          title={branch}
          disabled={!canWrite || !status || Boolean(running)}
          className="min-w-0 shrink disabled:opacity-100"
          render={<Button variant="ghost" size="xs" loading={busy} />}
        >
          <GitBranch aria-hidden="true" />
          <span className="truncate">{branch}</span>
          <ChevronsUpDown
            aria-hidden="true"
            className="text-muted-foreground"
          />
        </PopoverTrigger>
        <PopoverContent
          aria-label="Switch branch"
          align="start"
          side="top"
          className="w-72 gap-0 overflow-hidden p-0"
        >
          <Command
            query={query}
            onQueryChange={setQuery}
            value={highlighted}
            onValueChange={setHighlighted}
          >
            <CommandInput
              aria-label="Find or create a branch"
              placeholder="Find or create a branch"
            />
            <CommandEmpty>No matching branches.</CommandEmpty>
            <CommandList aria-label="Branches">
              {branches.map((name) => (
                <CommandItem
                  key={name}
                  value={name}
                  label={name}
                  onSelect={() =>
                    name === branch
                      ? setOpen(false)
                      : choose({ action: "switchBranch", branch: name })
                  }
                >
                  <GitBranch aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  {name === branch && (
                    <>
                      <span className="sr-only">(current)</span>
                      <Check aria-hidden="true" />
                    </>
                  )}
                </CommandItem>
              ))}
              {remoteBranches.map((name) => (
                <CommandItem
                  key={`origin/${name}`}
                  value={`origin/${name}`}
                  label={`origin/${name}`}
                  onSelect={() =>
                    choose({ action: "switchBranch", branch: name })
                  }
                >
                  <GitBranch aria-hidden="true" />
                  <span className="text-muted-foreground min-w-0 flex-1 truncate">
                    origin/{name}
                  </span>
                </CommandItem>
              ))}
              {isNew && (
                <CommandItem
                  value={`create:${typed}`}
                  label={`Create branch ${query}`}
                  onSelect={() =>
                    choose({ action: "createBranch", branch: typed })
                  }
                >
                  <Plus aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">
                    Create branch “{typed}”
                  </span>
                </CommandItem>
              )}
            </CommandList>
          </Command>
          <div className="flex justify-end border-t p-1">
            <Button
              variant="ghost"
              size="xs"
              disabled={!deletable}
              onClick={() => {
                if (!deletable) return;
                setOpen(false);
                setDeleting({ name: deletable, unmerged: false });
              }}
            >
              {deletable ? `Delete ${deletable}…` : "Delete…"}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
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
    </>
  );
}

function CommitForm({
  status,
  running,
  run,
}: GitActions & { status?: GitStatus }) {
  const { projectId } = useWorkspace();
  const [message, setMessage] = useState("");
  const suggestion = useMutation({
    mutationFn: () => suggestCommitMessage(projectId),
  });
  const { changes = [], merge } = status ?? {};
  const paths = pathsOf(changes, "unstaged");
  const nothingStaged = !changes.some(({ staged }) => staged) && !merge;

  function suggest() {
    suggestion.mutate(undefined, {
      onSuccess: (suggested) =>
        // What was typed while waiting is not replaced.
        setMessage((current) => (current === message ? suggested : current)),
    });
  }

  function commit(event: FormEvent) {
    event.preventDefault();
    if (!message.trim()) return;
    const save = () =>
      run({ action: "commit", message: message.trim() }, () => setMessage(""));
    if (nothingStaged) run({ action: "stage", paths }, save);
    else save();
  }

  return (
    <form className="flex shrink-0 flex-col border-t" onSubmit={commit}>
      <Textarea
        aria-label="Commit message"
        placeholder="Commit message"
        value={message}
        rows={4}
        className="placeholder:text-muted-foreground field-sizing-content max-h-48 min-h-20 resize-none px-3 py-2 text-base outline-none md:text-[0.8125rem]"
        onValueChange={setMessage}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey))
            commit(event);
        }}
      />
      {suggestion.isError && (
        <p role="alert" className="text-destructive px-3 pb-2 text-xs">
          {suggestion.error.message}
        </p>
      )}
      <div className="flex h-9 items-center justify-between gap-2 border-t px-1.5">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Suggest a commit message"
          title="Suggest a commit message"
          loading={suggestion.isPending}
          disabled={Boolean(running) || changes.length === 0}
          onClick={suggest}
        >
          <Sparkles aria-hidden="true" />
        </Button>
        <Button
          type="submit"
          size="xs"
          disabled={
            Boolean(running) ||
            !message.trim() ||
            (changes.length === 0 && !merge)
          }
          loading={running?.action === "commit"}
        >
          {nothingStaged && changes.length > 0 ? "Commit All" : "Commit"}
        </Button>
      </div>
    </form>
  );
}

const subjectOf = (message: string) => message.split("\n", 1)[0];
const dates = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

function History({ commits }: { commits: GitStatus["commits"] }) {
  if (commits.length === 0)
    return (
      <p className="text-muted-foreground grid h-full place-items-center px-4 text-center text-xs">
        No commits yet
      </p>
    );
  return (
    <ol className="py-1">
      {commits.map(({ oid, message, author, createdAt }) => (
        <li key={oid} className="hover:bg-muted/50 px-3 py-1.5" title={message}>
          <div className="truncate text-[0.8125rem]">{subjectOf(message)}</div>
          <div className="text-muted-foreground flex gap-1.5 text-xs">
            <span className="truncate">{author}</span>
            <span aria-hidden="true">·</span>
            <time dateTime={createdAt} className="shrink-0">
              {dates.format(new Date(createdAt))}
            </time>
            <span className="ms-auto font-mono">{oid.slice(0, 7)}</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

function LinkDialog({
  open,
  onOpenChange,
  running,
  run,
}: GitActions & { open: boolean; onOpenChange: (open: boolean) => void }) {
  function link(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const remoteUrl = String(
      new FormData(event.currentTarget).get("url"),
    ).trim();
    if (!remoteUrl) return;
    onOpenChange(false);
    run({ action: "link", remoteUrl });
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Link a repository</DialogTitle>
          <DialogDescription>
            Push to and pull from a Git remote. To use a private one,{" "}
            <Link to="/settings/connections">connect its Git provider</Link>.
          </DialogDescription>
        </DialogHeader>
        <form id="link-repository" onSubmit={link}>
          <Field>
            <FieldLabel>Remote repository URL</FieldLabel>
            <Input
              name="url"
              type="url"
              required
              placeholder="https://github.com/org/repo.git"
            />
          </Field>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="link-repository"
            disabled={Boolean(running)}
          >
            Link repository
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
