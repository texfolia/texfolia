import {
  IconAlertCircle,
  IconCircleCheck,
  IconFiles,
  IconGitBranch,
  IconHistory,
  IconLayoutSidebarLeftExpand,
  IconListTree,
  IconMessage,
  IconNotes,
  IconPlayerPlay,
  IconSearch,
  IconTimeline,
  IconUsers,
} from "@tabler/icons-react";
import type { WordCount } from "@texfolia/latex-prose";
import { Badge } from "@texfolia/ui/components/badge";
import { Button } from "@texfolia/ui/components/button";
import { Spinner } from "@texfolia/ui/components/spinner";
import { memo, useSyncExternalStore } from "react";

import type { Store } from "#/lib/external-store";
import type {
  PanelView,
  WorkspaceChrome,
} from "#/lib/workspace/workspace-layout";
import type { CompileStatus } from "#/routes/project/$projectId/-hooks/use-compilation";
import type { Cursor } from "#/routes/project/$projectId/-hooks/use-dock-panels";
import { useProblemCount } from "#/routes/project/$projectId/-hooks/use-workspace-problems";
import type { GitBranchState } from "#/routes/project/$projectId/-hooks/use-workspace-session";

import { WordCountPlaceholder, WordCountStatus } from "./word-count-status";
import { WorkspacePresence } from "./workspace-presence";

const sidebarViews = [
  { view: "files", label: "Files", icon: IconFiles },
  { view: "outline", label: "Outline", icon: IconListTree },
  { view: "search", label: "Search", icon: IconSearch },
  { view: "git", label: "Git", icon: IconGitBranch },
  { view: "comments", label: "Comments", icon: IconMessage },
  { view: "collaboration", label: "Collaboration", icon: IconUsers },
] satisfies {
  view: WorkspaceChrome["rightView"];
  label: string;
  icon: typeof IconFiles;
}[];

const compileStatuses: CompileStatus[] = [
  "Compiling…",
  "Finalizing…",
  "Compile failed",
  "Out of date",
  "Up to date",
  "Not compiled",
];

/** Subscribes by itself, so a changing count renders nothing else. */
function LiveWordCount({
  words,
  onReveal,
}: {
  words: Store<WordCount>;
  onReveal: (path: string, line: number) => void;
}) {
  const count = useSyncExternalStore(words.subscribe, words.get);
  return <WordCountStatus words={count} onReveal={onReveal} />;
}

/**
 * Subscribes by itself, so a moving cursor renders nothing else. Its box is
 * always there and sized for "Ln 9999, Col 999", so the status bar doesn't
 * move when the cursor leaves an editor or the numbers gain a digit. The
 * text starts at the box's left edge and grows into the reserved space.
 */
function CursorPosition({ cursor }: { cursor: Store<Cursor | undefined> }) {
  const position = useSyncExternalStore(cursor.subscribe, cursor.get);
  return (
    <span className="shrink-0 px-2 tabular-nums">
      <span className="inline-block min-w-[16ch] max-sm:hidden">
        {position && `Ln ${position.line}, Col ${position.column}`}
      </span>
      <span className="inline-block min-w-[8ch] sm:hidden">
        {position && `${position.line}:${position.column}`}
      </span>
    </span>
  );
}

export const WorkspaceStatusBar = memo(function WorkspaceStatusBar({
  chrome,
  onChrome,
  onTogglePanel,
  assistantAvailable,
  unresolvedCommentCount,
  compileStatus,
  compileDisabled,
  onCompile,
  words,
  wordsExpected,
  onRevealWords,
  git,
  scratchpadDisabled,
  onScratchpad,
  paths,
  onOpenFile,
  location,
  cursor,
}: {
  chrome: WorkspaceChrome;
  onChrome: (patch: Partial<WorkspaceChrome>) => void;
  onTogglePanel: (view: PanelView) => void;
  assistantAvailable: boolean;
  unresolvedCommentCount: number;
  compileStatus: CompileStatus;
  compileDisabled: boolean;
  onCompile: () => void;
  /** Omitted when the project has no main file, or while it's counted. */
  words: Store<WordCount> | undefined;
  /** The project has a main file, so a count is coming. */
  wordsExpected: boolean;
  onRevealWords: (path: string, line: number) => void;
  git: GitBranchState;
  scratchpadDisabled: boolean;
  onScratchpad: () => void;
  paths: ReadonlyMap<string, string>;
  onOpenFile: (nodeId: string) => void;
  /** The active tab's path. */
  location: string;
  cursor: Store<Cursor | undefined>;
}) {
  const problemCount = useProblemCount();
  return (
    <footer
      data-workspace-status=""
      aria-label="Workspace status"
      className="z-20 flex h-8 shrink-0 items-center gap-1 border-t bg-(--status-background) px-1 text-xs text-(--status-foreground)"
    >
      {assistantAvailable && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="aria-pressed:bg-muted"
          aria-label="Toggle chat history"
          title="Chat history"
          aria-pressed={chrome.historyOpen}
          onClick={() => onChrome({ historyOpen: !chrome.historyOpen })}
        >
          <IconHistory />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-xs"
        className="aria-pressed:bg-muted"
        aria-label="Toggle agents sidebar"
        title="AI assistant"
        aria-pressed={chrome.agentsOpen}
        onClick={() => onChrome({ agentsOpen: !chrome.agentsOpen })}
      >
        <IconLayoutSidebarLeftExpand />
      </Button>
      <Button
        variant="ghost"
        size="xs"
        className="aria-pressed:bg-muted"
        aria-label={`Problems (${problemCount})`}
        aria-controls="workspace-panel"
        aria-pressed={chrome.panelOpen && chrome.panelView === "problems"}
        onClick={() => onTogglePanel("problems")}
      >
        <IconAlertCircle />
        <span className="max-sm:hidden">Problems</span> ({problemCount})
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        className="aria-pressed:bg-muted"
        aria-label="Compile logs"
        title="Compile logs"
        aria-controls="workspace-panel"
        aria-pressed={chrome.panelOpen && chrome.panelView === "logs"}
        onClick={() => onTogglePanel("logs")}
      >
        <IconTimeline />
      </Button>
      <Button
        variant="ghost"
        size="xs"
        disabled={compileDisabled}
        onClick={onCompile}
        aria-label={`Compile status: ${compileStatus}`}
        title={
          compileStatus === "Compiling…"
            ? "Compiling…"
            : compileStatus === "Finalizing…"
              ? "Fast preview shown — finalizing cross-references and bibliography…"
              : `${compileStatus} — click to compile`
        }
      >
        {compileStatus === "Compiling…" || compileStatus === "Finalizing…" ? (
          <Spinner aria-hidden />
        ) : compileStatus === "Up to date" ? (
          <IconCircleCheck />
        ) : compileStatus === "Compile failed" ? (
          <IconAlertCircle />
        ) : (
          <IconPlayerPlay />
        )}
        {/* Every status shares one grid cell, so the button keeps the width
            of the longest and the buttons after it never move. */}
        <span className="grid text-left max-sm:hidden">
          {compileStatuses.map((status) => (
            <span
              key={status}
              aria-hidden={status !== compileStatus}
              className={
                status === compileStatus
                  ? "[grid-area:1/1]"
                  : "invisible [grid-area:1/1]"
              }
            >
              {status}
            </span>
          ))}
        </span>
      </Button>
      {words ? (
        <LiveWordCount words={words} onReveal={onRevealWords} />
      ) : (
        wordsExpected && <WordCountPlaceholder />
      )}
      <WorkspacePresence
        paths={paths}
        onOpenFile={onOpenFile}
        onOpenScratchpad={onScratchpad}
        onOpenCollaboration={() =>
          onChrome({ rightOpen: true, rightView: "collaboration" })
        }
      />
      <Button
        variant="ghost"
        size="xs"
        aria-label="Open scratchpad"
        title="Scratchpad: shared project notes"
        disabled={scratchpadDisabled}
        onClick={onScratchpad}
      >
        <IconNotes />
        <span className="max-sm:hidden">Scratchpad</span>
      </Button>
      {(git.kind === "unavailable" || git.name) && (
        <Button
          variant="ghost"
          size="xs"
          className="max-sm:hidden"
          title={git.kind === "unavailable" ? git.message : undefined}
          onClick={() => onChrome({ rightOpen: true, rightView: "git" })}
        >
          {git.kind === "unavailable" ? (
            <>
              <IconAlertCircle />
              Git unavailable
            </>
          ) : (
            <>
              <IconGitBranch />
              {git.name}
            </>
          )}
        </Button>
      )}
      <span className="min-w-0 flex-1 truncate px-2 text-right max-sm:hidden">
        {location}
      </span>
      <CursorPosition cursor={cursor} />
      <div
        role="toolbar"
        aria-label="Right sidebar views"
        className="ml-auto flex shrink-0 items-center gap-0.5"
      >
        {sidebarViews.map(({ view, label, icon: Icon }) => {
          const commentBadge =
            view === "comments" && unresolvedCommentCount > 0
              ? unresolvedCommentCount
              : 0;
          const accessibleLabel =
            commentBadge > 0 ? `${label} (${commentBadge} unresolved)` : label;
          return (
            <Button
              key={view}
              variant="ghost"
              size={commentBadge > 0 ? "xs" : "icon-xs"}
              className="aria-pressed:bg-muted gap-1"
              aria-label={accessibleLabel}
              title={accessibleLabel}
              aria-controls="project-sidebar"
              aria-pressed={chrome.rightOpen && chrome.rightView === view}
              onClick={() =>
                onChrome({
                  rightView: view,
                  rightOpen: !(chrome.rightOpen && chrome.rightView === view),
                })
              }
            >
              <Icon />
              {commentBadge > 0 && (
                <Badge className="h-4 px-1.5 tabular-nums">
                  {commentBadge > 99 ? "99+" : commentBadge}
                </Badge>
              )}
            </Button>
          );
        })}
      </div>
    </footer>
  );
});
