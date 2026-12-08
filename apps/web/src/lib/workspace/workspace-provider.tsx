import type { BuildSnapshot } from "@texfolia/contracts";
import type { FileDiagnostic } from "@texfolia/latex";
import { createContext, type ReactNode, useContext } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { createStore, type StoreApi } from "zustand/vanilla";

import type { CollaborativeFile } from "#/lib/collaboration/file";
import type { EditorHandle } from "#/lib/editor/handle";
import type { latexCompletion } from "#/lib/editor/latex/analysis/completion";
import type { OutlineEntry } from "#/lib/editor/latex/analysis/outline";
import type { FormatSettings } from "#/lib/editor/latex/format";
import type { LintRules } from "#/lib/editor/latex/language";
import type { SyncTexBox, SyncTexHandle } from "#/lib/editor/latex/synctex";
import type { EditorCommand } from "#/lib/editor/position";
import type { Store } from "#/lib/external-store";
import type { MentionCandidate } from "#/lib/mentions/tokens";
import type { FileDrafts } from "#/lib/workspace/file-drafts";
import type { Comments } from "#/routes/project/$projectId/-hooks/use-comments";
import type { SyntaxProblems } from "#/routes/project/$projectId/-hooks/use-workspace-problems";

export type { FileState } from "#/lib/workspace/file-drafts";

/**
 * What never changes while the workspace is open: its actions, the project, and
 * the drafts. Reading it never renders again.
 */
export type WorkspaceActions = {
  projectId: string;
  /** Each file's text. Subscribe to it to show text that changes. */
  drafts: FileDrafts;
  /** Document outline emitted by the analysis worker. */
  outline: Store<OutlineEntry[]>;
  /**
   * Connects a text file's document, or the scratchpad's, until the returned
   * function is called.
   */
  holdDocument: (id: string) => () => void;
  /** Edits a text file's collaborative document, connecting it if needed. */
  editDocument: (
    id: string,
    run: (file: CollaborativeFile) => void,
    options?: { latest?: boolean },
  ) => Promise<void>;
  reveal: (
    path: string,
    line?: number,
    column?: number,
    length?: number,
  ) => void;
  // Opens a text file and scrolls to a range without moving its selection.
  revealRange: (nodeId: string, range: { from: number; to: number }) => void;
  /** Shows a source line in the PDF; false when SyncTeX can't now. */
  revealPdf: (path: string, line: number) => boolean;
  closeTabs: (id: string, mode: "one" | "others" | "all" | "right") => void;
  keepOpen: (id: string) => void;
  openMarkdownPreview: (id: string) => void;
  addSymbolPackage: (packageName: string) => void;
  /** Uploads pasted or dropped images into the project assets folder and returns their paths. */
  uploadImages: (files: File[]) => Promise<string[]>;
  /** Deletes a project node by its project-relative path. */
  deleteNode: (path: string) => Promise<void>;
  /** Opens Add reference; `key` names an undefined citation to define. */
  addReference: (key?: string) => void;
  /** Opens the assistant with text to send, which the user still sends. */
  askAi: (prompt: string) => void;
  registerEditor: (id: string, editor: EditorHandle | null) => void;
  registerCommands: (
    id: string,
    run: ((command: EditorCommand) => void) | null,
  ) => void;
  reportCursor: (
    id: string,
    position: { line: number; column: number },
  ) => void;
  reportSyntax: (path: string, problems: FileDiagnostic[]) => void;
  /**
   * Each editor's lint and syntax problems, which change as people type. Read
   * them with `useAllProblems` or `useProblemCount`.
   */
  syntaxProblems: SyntaxProblems;
  /** Calls the listener after each analysis, which may change `labels`. */
  subscribeAnalysis: (listener: () => void) => () => void;
  reportGitBranch: (branch: string | null) => void;
  /** Logs the failure and shows "Git unavailable" in the status bar. */
  reportGitFailure: (error: unknown) => void;
  /** Runs full convergence if the current PDF is an unconverged fast preview. */
  ensureConverged: () => Promise<File | null>;
};

/** The project's files and the editors' state. */
export type Workspace = {
  /** Live documents: files that are open, or whose edits are unsaved. */
  collaboration: ReadonlyMap<string, CollaborativeFile>;
  /** The scratchpad's live document, while its tab or preview is open. */
  scratchpad: CollaborativeFile | undefined;
  canWrite: boolean;
  paths: ReadonlyMap<string, string>;
  /** The main LaTeX file, if there is one. */
  main: { id: string; path: string } | undefined;
  completion: ReturnType<typeof latexCompletion>;
  /** Every `\label` in the project, as the latest analysis found them. */
  labels: () => readonly string[];
  jump:
    | {
        id: string;
        line: number;
        column?: number;
        length?: number;
        range?: { from: number; to: number };
      }
    | undefined;
  comments: Comments;
  mentionCandidates: readonly MentionCandidate[];
  formatSettings: FormatSettings;
  /** Lint rule levels from the project's texfolia.toml `[lint.rules]`. */
  lintRules: LintRules | undefined;
};

/** The latest build and the PDF on screen. */
export type WorkspaceBuild = {
  build: BuildSnapshot | null;
  stale: boolean;
  converging: boolean;
  pdf: File | null;
  pdfSaveState: "saved" | "saving" | "not-saved";
  synctex: SyncTexHandle | null;
  pdfJump: { key: string; location: SyncTexBox } | null;
};

/** Problems, which change as the analysis follows edits. */
export type WorkspaceDiagnostics = {
  /** Analysis, compile and config problems, by file. */
  problems: ReadonlyMap<string, FileDiagnostic[]>;
  /** The same problems, in one list. Editors report the rest themselves. */
  projectProblems: readonly FileDiagnostic[];
};

/** Everything the workspace shows that changes while it is open. */
export type WorkspaceState = Workspace & WorkspaceBuild & WorkspaceDiagnostics;
export type WorkspaceStore = StoreApi<WorkspaceState>;

export function createWorkspaceStore(initial: WorkspaceState) {
  return createStore<WorkspaceState>()(() => initial);
}

const ActionsContext = createContext<WorkspaceActions | null>(null);
const StoreContext = createContext<WorkspaceStore | null>(null);

/**
 * Injects the workspace's actions and its store, neither of which changes
 * while the workspace is open. Components read the state with selectors, so
 * they render only when the slice they use changes.
 */
export function WorkspaceProvider({
  actions,
  store,
  children,
}: {
  actions: WorkspaceActions;
  store: WorkspaceStore;
  children: ReactNode;
}) {
  return (
    <ActionsContext value={actions}>
      <StoreContext value={store}>{children}</StoreContext>
    </ActionsContext>
  );
}

function required<T>(value: T | null) {
  if (!value) throw new Error("Missing project workspace");
  return value;
}

export function useWorkspaceActions() {
  return required(useContext(ActionsContext));
}
/** The workspace store itself, for reading the latest state in events. */
function useWorkspaceStore() {
  return required(useContext(StoreContext));
}
/**
 * A slice of the workspace's state. Return a field, or an object or array of
 * fields: those are compared shallowly, so they render only when one changes.
 */
export function useWorkspace<T>(selector: (state: WorkspaceState) => T): T {
  return useStore(useWorkspaceStore(), useShallow(selector));
}
