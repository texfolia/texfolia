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
import { useSyncExternalStore } from "react";

import {
  StatusBar,
  StatusBarCursor,
  StatusBarItem,
  StatusBarText,
} from "#/components/editor/status-bar";
import { WordCountStatus } from "#/components/editor/word-count";
import { Badge } from "#/components/ui/badge";
import { Spinner } from "#/components/ui/spinner";
import type { Store } from "#/lib/external-store";
import type {
  PanelView,
  WorkspaceChrome,
} from "#/lib/workspace/workspace-layout";
import type { CompileStatus } from "#/routes/project/$projectId/-hooks/use-compilation";
import type { Cursor } from "#/routes/project/$projectId/-hooks/use-dock-panels";
import type { GitBranchState } from "#/routes/project/$projectId/-hooks/use-workspace-session";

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

/** Subscribes by itself, so a moving cursor renders nothing else. */
function CursorPosition({ cursor }: { cursor: Store<Cursor | undefined> }) {
  const position = useSyncExternalStore(cursor.subscribe, cursor.get);
  if (!position) return null;
  return <StatusBarCursor line={position.line} column={position.column} />;
}

export function WorkspaceStatusBar({
  chrome,
  onChrome,
  onTogglePanel,
  problemCount,
  unresolvedCommentCount,
  compileStatus,
  compileDisabled,
  onCompile,
  words,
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
  problemCount: number;
  unresolvedCommentCount: number;
  compileStatus: CompileStatus;
  compileDisabled: boolean;
  onCompile: () => void;
  /** Omitted when the project has no main file. */
  words: WordCount | undefined;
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
  return (
    <StatusBar
      aria-label="Workspace status"
      className="z-20 bg-(--status-background) text-(--status-foreground)"
    >
      <StatusBarItem
        size="icon-xs"
        aria-label="Toggle chat history"
        title="Chat history"
        aria-pressed={chrome.historyOpen}
        onClick={() => onChrome({ historyOpen: !chrome.historyOpen })}
      >
        <IconHistory />
      </StatusBarItem>
      <StatusBarItem
        size="icon-xs"
        aria-label="Toggle agents sidebar"
        aria-pressed={chrome.agentsOpen}
        onClick={() => onChrome({ agentsOpen: !chrome.agentsOpen })}
      >
        <IconLayoutSidebarLeftExpand />
      </StatusBarItem>
      <StatusBarItem
        size="xs"
        aria-label={`Problems (${problemCount})`}
        aria-controls="workspace-panel"
        aria-pressed={chrome.panelOpen && chrome.panelView === "problems"}
        onClick={() => onTogglePanel("problems")}
      >
        <IconAlertCircle />
        <span className="max-sm:hidden">Problems</span> ({problemCount})
      </StatusBarItem>
      <StatusBarItem
        size="icon-xs"
        aria-label="Compile logs"
        title="Compile logs"
        aria-controls="workspace-panel"
        aria-pressed={chrome.panelOpen && chrome.panelView === "logs"}
        onClick={() => onTogglePanel("logs")}
      >
        <IconTimeline />
      </StatusBarItem>
      <StatusBarItem
        size="xs"
        disabled={compileDisabled}
        onClick={onCompile}
        aria-label={`Compile status: ${compileStatus}`}
        title={compileStatus}
      >
        {compileStatus === "Compiling…" ? (
          <Spinner aria-hidden />
        ) : compileStatus === "Up to date" ? (
          <IconCircleCheck />
        ) : compileStatus === "Compile failed" ? (
          <IconAlertCircle />
        ) : (
          <IconPlayerPlay />
        )}
        <span className="max-sm:hidden">{compileStatus}</span>
      </StatusBarItem>
      {words && <WordCountStatus words={words} onReveal={onRevealWords} />}
      <WorkspacePresence
        paths={paths}
        onOpenFile={onOpenFile}
        onOpenScratchpad={onScratchpad}
        onOpenCollaboration={() =>
          onChrome({ rightOpen: true, rightView: "collaboration" })
        }
      />
      <StatusBarItem
        size="xs"
        aria-label="Open scratchpad"
        title="Scratchpad: shared project notes"
        disabled={scratchpadDisabled}
        onClick={onScratchpad}
      >
        <IconNotes />
        <span className="max-sm:hidden">Scratchpad</span>
      </StatusBarItem>
      {(git.kind === "unavailable" || git.name) && (
        <StatusBarItem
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
        </StatusBarItem>
      )}
      <StatusBarText className="flex-1 text-right max-sm:hidden">
        {location}
      </StatusBarText>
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
            <StatusBarItem
              key={view}
              size={commentBadge > 0 ? "xs" : "icon-xs"}
              className="gap-1"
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
            </StatusBarItem>
          );
        })}
      </div>
    </StatusBar>
  );
}
