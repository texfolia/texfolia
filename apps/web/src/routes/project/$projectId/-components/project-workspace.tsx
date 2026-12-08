import { useLiveQuery } from "@tanstack/react-db";
import { useNavigate } from "@tanstack/react-router";
import { SidebarProvider } from "@texfolia/ui/components/sidebar";
import { toast } from "@texfolia/ui/components/toast";
import { cn } from "cn";
import { DockviewReact, type DockviewReadyEvent } from "dockview-react";
import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import "dockview-react/dist/styles/dockview.css";
import "./workspace.css";

import { useIdle } from "#/hooks/use-idle";
import { useStableActions } from "#/hooks/use-stable-callback";
import { planUpgradePrompt } from "#/lib/billing/plan-limit-messages";
import { CollaborationConnection } from "#/lib/collaboration/connection";
import { scratchpadId } from "#/lib/collaboration/protocol";
import { withFmtConfig } from "#/lib/editor/latex/format";
import { invalidProjectPaths, projectPaths } from "#/lib/projects/paths";
import type { ProjectDetails } from "#/lib/projects/project.functions";
import { uploadProjectAssets } from "#/lib/projects/upload";
import { useSettings } from "#/lib/settings/settings-provider";
import {
  ShortcutScope,
  useAppShortcut,
} from "#/lib/shortcuts/shortcuts-provider";
import { FileDrafts } from "#/lib/workspace/file-drafts";
import { useProjectFiles } from "#/lib/workspace/project-files-provider";
import { recordRecentProject } from "#/lib/workspace/recent-projects";
import { workspaceLayoutKey } from "#/lib/workspace/workspace-layout";
import {
  createWorkspaceStore,
  type WorkspaceActions,
  WorkspaceProvider,
  type WorkspaceState,
} from "#/lib/workspace/workspace-provider";
import { useCollaborationFiles } from "#/routes/project/$projectId/-hooks/use-collaboration-files";
import { useComments } from "#/routes/project/$projectId/-hooks/use-comments";
import { useCompilation } from "#/routes/project/$projectId/-hooks/use-compilation";
import {
  scratchpadTitle,
  useDockPanels,
} from "#/routes/project/$projectId/-hooks/use-dock-panels";
import { useMainDocument } from "#/routes/project/$projectId/-hooks/use-main-document";
import { useMentionCandidates } from "#/routes/project/$projectId/-hooks/use-mention-candidates";
import { usePalette } from "#/routes/project/$projectId/-hooks/use-palette";
import { useProjectDocuments } from "#/routes/project/$projectId/-hooks/use-project-documents";
import { useReferences } from "#/routes/project/$projectId/-hooks/use-references";
import { useSavedSources } from "#/routes/project/$projectId/-hooks/use-saved-sources";
import { useScratchpad } from "#/routes/project/$projectId/-hooks/use-scratchpad";
import { useSourceSave } from "#/routes/project/$projectId/-hooks/use-source-save";
import { useSyncTex } from "#/routes/project/$projectId/-hooks/use-synctex";
import {
  useToolchainConfig,
  useToolchainConfigEditor,
} from "#/routes/project/$projectId/-hooks/use-toolchain-config";
import { useWorkspaceChrome } from "#/routes/project/$projectId/-hooks/use-workspace-chrome";
import { useWorkspaceProblems } from "#/routes/project/$projectId/-hooks/use-workspace-problems";
import { useWorkspaceRequests } from "#/routes/project/$projectId/-hooks/use-workspace-requests";
import {
  useExitWhenStorageCleared,
  useGitBranch,
} from "#/routes/project/$projectId/-hooks/use-workspace-session";

import type { CreateNodeHandle } from "./create-node-form";
import { dockComponents, dockTabComponents, FileTab } from "./dock-panels";
import { lazyPanel } from "./lazy-panel";
import type { ProjectExportHandle } from "./project-export";
import { ProjectSidebar } from "./project-sidebar";
import { SidebarResize } from "./sidebar-resize";
import type { UploadSourceHandle } from "./upload-source";
import { WorkspaceAgentsSidebar } from "./workspace-agents-sidebar";
import { workspaceCommands } from "./workspace-commands";
import { WorkspaceDialogs } from "./workspace-dialogs";
import { WorkspaceMenu } from "./workspace-menu";
import { WorkspaceStatusBar } from "./workspace-status-bar";

const WorkspacePanel = lazyPanel("This panel", async () => {
  const { WorkspacePanel } = await import("./workspace-panel");
  return WorkspacePanel;
});

const dockTheme = { name: "texfolia", className: "dockview-theme-texfolia" };

function tabLocation(
  id: string | undefined,
  paths: ReadonlyMap<string, string>,
) {
  if (!id) return "LaTeX workspace";
  if (id === scratchpadId) return scratchpadTitle;
  if (id.startsWith("out:")) return `out/${id.slice(4)}`;
  return paths.get(id) ?? "";
}

/** Shows a toast once per distinct error message; resets when cleared. */
function useErrorToast(
  title: string,
  message: string | null | undefined,
  options?: {
    onUpgrade?: () => void;
    action?: { label: string; onClick: () => void };
  },
) {
  const shown = useRef<string | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  useEffect(() => {
    if (!message) {
      shown.current = null;
      return;
    }
    if (shown.current === message) return;
    shown.current = message;
    const isUpgrade = message.endsWith(planUpgradePrompt);
    const description = isUpgrade
      ? message.slice(0, -planUpgradePrompt.length).trim()
      : message;
    const action = isUpgrade
      ? optionsRef.current?.onUpgrade
        ? { label: "View plans", onClick: optionsRef.current.onUpgrade }
        : undefined
      : optionsRef.current?.action;
    const id = toast.add({
      title,
      description,
      type: "error",
      actionProps: action
        ? {
            children: action.label,
            onClick: () => {
              toast.close(id);
              action.onClick();
            },
          }
        : undefined,
    });
  }, [title, message]);
}

export function ProjectWorkspace({
  project,
  userId,
  initialThread,
  initialView,
}: {
  project: ProjectDetails;
  userId: string;
  initialThread?: string;
  initialView?: "scratchpad";
}) {
  const navigate = useNavigate();
  const files = useProjectFiles();
  const fileStatus = useSyncExternalStore(
    files.subscribe,
    files.getStatus,
    files.getStatus,
  );
  const canWrite = fileStatus.canWrite ?? project.canWrite;
  const { id: projectId, name, assistantAvailable } = project;
  const { data: nodes } = useLiveQuery(files.nodes);
  const container = useRef<HTMLDivElement>(null);
  const rightSidebarRef = useRef<HTMLDivElement>(null);
  const createRef = useRef<CreateNodeHandle | null>(null);
  const uploadRef = useRef<UploadSourceHandle | null>(null);
  const exportRef = useRef<ProjectExportHandle | null>(null);
  // Each file's live and saved text, shared with the editors by reference.
  // Seed preloaded sources immediately so texfolia.toml and read-only previews
  // are available on first render before Dockview and Yjs finish connecting.
  const [drafts] = useState(() => {
    const initial = new FileDrafts();
    for (const [id, value] of Object.entries(project.sourceContents))
      initial.set(id, { value, savedValue: value });
    return initial;
  });
  const [ready, setReady] = useState(false);
  const [switchingProject, setSwitchingProject] = useState(false);
  const layoutKey = workspaceLayoutKey(userId, projectId);
  useExitWhenStorageCleared([layoutKey]);
  useEffect(() => {
    recordRecentProject(userId, projectId);
  }, [userId, projectId]);
  // Requests the editor does not need to show itself wait until it is idle.
  const idle = useIdle(ready);
  const git = useGitBranch(projectId, {
    initialBranch: project.gitBranch,
    initialGitVersion: project.gitVersion,
    gitVersion: fileStatus.gitVersion ?? project.gitVersion,
  });
  const {
    compile: compileSettings,
    open: settingsOpen,
    setOpen: setSettingsOpen,
    syncProjectConfig,
  } = useSettings(({ preferences, open, setOpen, syncProjectConfig }) => ({
    compile: preferences.compile,
    open,
    setOpen,
    syncProjectConfig,
  }));
  const toolchain = useToolchainConfig(nodes, drafts, project.initialConfig);

  const {
    paths,
    mainFile,
    problems: analysisProblems,
    words,
    outline,
    update,
    revision,
    completion,
    readAnalysis,
    subscribeAnalysis,
  } = useProjectDocuments(nodes, toolchain.settings.mainFile);
  const labels = useCallback(() => readAnalysis().labels, [readAnalysis]);
  const main = mainFile?.path;
  const mainId = mainFile?.id;

  const userClosedPdf = useRef(false);
  const compiledPdfPathRef = useRef<string | undefined>(undefined);
  const panels = useDockPanels({
    files,
    nodes,
    paths,
    drafts,
    ready,
    mainId,
    updateAnalysis: update,
    onCloseGenerated: (closedPath) => {
      if (closedPath === compiledPdfPathRef.current)
        userClosedPdf.current = true;
    },
  });
  // The route remounts per project, so this marks when this editor opened.
  const [openedAt] = useState(() => performance.now());
  const { chrome, updateChrome, togglePanel, persistLayout, initialDock } =
    useWorkspaceChrome({
      layoutKey,
      dock: panels.api,
      ready,
      assistantAvailable,
    });
  // One multiplexed collaboration WebSocket shared by open files and scratchpad.
  const [collaborationConnection] = useState(
    () => new CollaborationConnection(projectId),
  );
  useEffect(
    () => () => collaborationConnection.destroy(),
    [collaborationConnection],
  );
  const collaboration = useCollaborationFiles({
    projectId,
    userId,
    canWrite,
    ready: true,
    nodes,
    deleted: fileStatus.deleted,
    connection: collaborationConnection,
    onSaved: (id, saved, file) =>
      sources.recordSaved(id, saved, file.text.toString()),
    onChange: observeChange,
    onClose: (id, file) => savedSources.keep(id, file),
  });
  const savedSources = useSavedSources({
    project,
    // Files no editor shows load after the ones that are.
    ready: idle,
    files,
    collaboration,
    drafts,
    onLoaded: (id, value) => {
      const path = paths.get(id);
      if (path) update(path, value);
      panels.refreshTitle(id);
    },
  });
  const sources = useSourceSave({
    projectId,
    canWrite,
    ready,
    files,
    collaboration,
    drafts,
    refreshSaved: savedSources.refresh,
    refreshTitle: panels.refreshTitle,
  });
  const scratchpad = useScratchpad({
    projectId,
    userId,
    canWrite,
    ready,
    connection: collaborationConnection,
    onChange: panels.showScratchpad,
  });
  const { hold } = collaboration;
  const { hold: holdScratchpad } = scratchpad;
  const holdDocument = useCallback(
    (id: string) => (id === scratchpadId ? holdScratchpad(id) : hold(id)),
    [hold, holdScratchpad],
  );
  // Start syncing the main document as soon as the workspace mounts, before
  // Dockview restores tabs and DocumentEditor takes over the hold.
  useEffect(() => {
    if (ready || !mainId) return;
    return holdDocument(mainId);
  }, [ready, mainId, holdDocument]);
  const writable = canWrite;
  const compilation = useCompilation({
    projectId,
    canWrite,
    main,
    nodes,
    revision,
    afterIdle: compileSettings.afterIdle,
    fastPreview: compileSettings.fastPreview,
    initialBuild: project.initialBuild,
    saveSources: sources.saveSources,
    saveInProgress: sources.saveInProgress,
    sourceFiles: () => sources.sourceFiles("compile"),
    requestBuild: (message, signal) =>
      collaborationConnection.compile(message, signal),
  });
  const { problems, projectProblems, syntax, reportSyntax } =
    useWorkspaceProblems({
      analysis: analysisProblems,
      compile: compilation.compileProblems,
      config: toolchain.problems,
    });
  const comments = useComments({
    projectId,
    userId,
    canComment: project.canComment,
    canWrite: writable,
    onShow: () => updateChrome({ rightOpen: true, rightView: "comments" }),
  });
  const [mentionsNeeded, setMentionsNeeded] = useState(false);
  const needsMentions =
    (chrome.rightOpen && chrome.rightView === "comments") ||
    panels.activeId === scratchpadId ||
    Boolean(comments.draft);
  if (needsMentions && !mentionsNeeded) setMentionsNeeded(true);
  const mentionCandidates = useMentionCandidates(projectId, mentionsNeeded);
  const handledDeepLink = useRef<string | null>(null);
  useEffect(() => {
    if (!ready) return;
    const key = initialThread
      ? `thread:${initialThread}`
      : initialView === "scratchpad"
        ? "view:scratchpad"
        : null;
    if (!key || handledDeepLink.current === key) return;
    handledDeepLink.current = key;
    if (initialThread) comments.selectThread(initialThread, true);
    else if (initialView === "scratchpad") panels.openScratchpad();
  }, [ready, initialThread, initialView, comments, panels]);
  const synctex = useSyncTex({
    projectId,
    build: compilation.build,
    pdfBuildId: compilation.pdfBuildId,
    paths,
  });
  const references = useReferences({
    writable,
    files,
    nodes,
    paths,
    drafts,
    panels,
    collaboration,
  });
  const { addReference } = references;
  const palette = usePalette({ nodes, paths, panels, compilation });
  const { activeId } = panels;
  const activePath = activeId ? paths.get(activeId) : undefined;
  const requests = useWorkspaceRequests({
    activePath,
    panels,
    build: compilation.build,
    stale: compilation.stale,
    synctex,
    updateChrome,
  });
  const { pdfJump, openSearch, askAi } = requests;
  const projectConfig = useToolchainConfigEditor({
    toolchain,
    canWrite: writable,
    files,
    drafts,
    edit: collaboration.edit,
    reveal: panels.reveal,
  });
  useEffect(
    () => syncProjectConfig(projectConfig),
    [syncProjectConfig, projectConfig],
  );
  useEffect(() => () => syncProjectConfig(undefined), [syncProjectConfig]);
  const mainDocument = useMainDocument({
    writable,
    setMainFile: (path) => projectConfig.edit(["compile", "main"], path),
    main,
    mainId,
    activePath,
    panels,
    collaboration,
  });

  function observeChange(id: string, value: string, local?: boolean) {
    const previous = drafts.get(id) ?? { value: "", savedValue: "" };
    const savedValue =
      !local &&
      collaboration.get(id)?.isSaved(files.sourceVersions[id]?.objectKey)
        ? value
        : previous.savedValue;
    drafts.set(id, { value, savedValue });
    panels.showMarkdownSource(id, value);
    const path = paths.get(id);
    if (path && previous.value !== value) {
      compilation.recordEdit(local);
      update(path, value);
    }
    // Opening a preview tab also reports its text; only edits keep it open.
    if (local) panels.keepOpen(id);
    panels.refreshTitle(id);
  }

  const editing =
    activeId === scratchpadId ||
    nodes.some((node) => node.id === activeId && node.kind === "text");
  const insertAvailable = {
    floats: editing && /\.(?:tex|ltx)$/i.test(activePath ?? ""),
    symbols: editing && /\.(?:tex|ltx|sty|cls)$/i.test(activePath ?? ""),
  };
  const compile = (
    cleanOrOptions?: Parameters<typeof compilation.compile>[0],
  ) => {
    userClosedPdf.current = false;
    void compilation.compile(cleanOrOptions);
  };
  const saveOnly = () => void sources.saveSources();
  const save = () => (compileSettings.onSave ? compile() : saveOnly());
  const openSettings = () => setSettingsOpen(true);

  async function switchProject(targetProjectId: string) {
    if (targetProjectId === projectId || switchingProject) return;
    setSwitchingProject(true);
    try {
      if (writable && ready) {
        const dirtySources =
          [...drafts.values()].some((d) => d.value !== d.savedValue) ||
          [...collaboration.snapshot.values()].some((f) => f.hasPendingEdits());
        if (dirtySources && !(await sources.saveSources())) return;
        if (scratchpad.file?.hasPendingEdits()) {
          try {
            await scratchpad.file.save();
          } catch (error) {
            toast.add({
              title: "Could not save scratchpad",
              description:
                error instanceof Error
                  ? error.message
                  : "Wait to reconnect before switching projects.",
              type: "error",
            });
            return;
          }
        }
      }
      void navigate({
        to: "/project/$projectId",
        params: { projectId: targetProjectId },
      });
    } finally {
      setSwitchingProject(false);
    }
  }

  const compiledPdfPath = compilation.build?.artifacts?.pdf ?? undefined;
  compiledPdfPathRef.current = compiledPdfPath;
  const pdfOpen =
    !!compiledPdfPath && panels.openGeneratedPaths.has(compiledPdfPath);
  const togglePdf = () => {
    if (!compiledPdfPath) return;
    if (pdfOpen) {
      userClosedPdf.current = true;
      panels.closeGenerated(compiledPdfPath);
    } else {
      userClosedPdf.current = false;
      panels.openGenerated(compiledPdfPath, true);
    }
  };

  // Auto-compile once on first open when a compilable project has no build yet.
  const didInitialCompile = useRef(false);
  const compileRef = useRef(compilation.compile);
  compileRef.current = compilation.compile;
  useEffect(() => {
    if (
      didInitialCompile.current ||
      !ready ||
      !writable ||
      !main ||
      !mainId ||
      !compilation.build ||
      compilation.compiling
    )
      return;
    didInitialCompile.current = true;
    if (compilation.build.current || compilation.build.artifacts) return;
    if (!files.sourceVersions[mainId]?.objectKey) return;
    const text = drafts.get(mainId)?.value ?? "";
    if (
      !text.includes("\\begin{document}") ||
      invalidProjectPaths(nodes).length
    )
      return;
    void compileRef.current(false, true);
  }, [
    ready,
    writable,
    main,
    mainId,
    files,
    compilation.build,
    compilation.compiling,
    drafts,
    nodes,
  ]);

  // Open the compiled PDF beside the source once a build produces it,
  // unless the user closed it or the viewport is phone-sized.
  const openGeneratedRef = useRef(panels.openGenerated);
  openGeneratedRef.current = panels.openGenerated;
  const lastOpenedPdfBuild = useRef<string | null>(null);
  useEffect(() => {
    const buildId = compilation.build?.artifacts?.id;
    if (!ready || !compiledPdfPath || !buildId) return;
    if (lastOpenedPdfBuild.current === buildId) return;
    lastOpenedPdfBuild.current = buildId;
    if (userClosedPdf.current || window.innerWidth < 768) return;
    openGeneratedRef.current(compiledPdfPath, true, { inactive: true });
  }, [ready, compiledPdfPath, compilation.build?.artifacts?.id]);

  // Transient workspace errors appear as toasts instead of banners above the dock.
  const openPricing = () => void navigate({ to: "/pricing" });
  const openLogs = () => updateChrome({ panelOpen: true, panelView: "logs" });
  const compileAlert =
    compilation.compileError ||
    (compilation.build?.current?.status === "failed" &&
    compilation.build.current.error?.endsWith(planUpgradePrompt)
      ? compilation.build.current.error
      : undefined);
  useErrorToast("Could not save", sources.sourceError || fileStatus.error, {
    onUpgrade: openPricing,
  });
  useErrorToast("Main document error", mainDocument.error);
  useErrorToast("Compile failed", compileAlert, {
    onUpgrade: openPricing,
    action: { label: "View logs", onClick: openLogs },
  });
  const commands = () =>
    workspaceCommands({
      writable,
      ready,
      idle: writable && ready && !sources.saving,
      editing,
      insertAvailable,
      compiling: compilation.compiling,
      main,
      activePath,
      chrome,
      updateChrome,
      togglePanel: () => togglePanel(),
      panels,
      palette,
      mainDocument,
      menus: { create: createRef, upload: uploadRef, export: exportRef },
      save,
      saveOnly,
      compile,
      pdfAvailable: !!compiledPdfPath,
      pdfOpen,
      togglePdf,
      openSearch,
      openSettings,
      addReference,
      askAboutSelection: requests.askAboutSelection,
    });
  // Every shortcut pauses while settings are open.
  const inWorkspace = { target: container, enabled: !settingsOpen };
  useAppShortcut("save", save, inWorkspace);
  useAppShortcut("saveWithoutCompiling", saveOnly, inWorkspace);
  useAppShortcut("compile", () => compile(), inWorkspace);
  useAppShortcut("cleanBuild", () => compile(true), {
    target: container,
    enabled: !settingsOpen && !compilation.compiling,
  });
  useAppShortcut("nextTab", () => panels.cycleTab(1), inWorkspace);
  useAppShortcut("previousTab", () => panels.cycleTab(-1), inWorkspace);
  useAppShortcut("projectSearch", openSearch, inWorkspace);
  // Wherever focus is, or the browser would print the page instead.
  useAppShortcut("quickOpen", () => palette.open("files"), {
    enabled: !settingsOpen,
  });
  useAppShortcut("commandPalette", () => palette.open("commands"), {
    enabled: !settingsOpen,
  });
  useAppShortcut(
    "sidebar",
    () => updateChrome({ rightOpen: !chrome.rightOpen }),
    inWorkspace,
  );
  useAppShortcut("panel", () => togglePanel(), inWorkspace);

  const actions = useStableActions({
    holdDocument,
    editDocument: (id, run, options) => {
      if (!writable)
        return Promise.reject(
          new Error("You do not have permission to edit this project."),
        );
      return collaboration.edit(id, run, options);
    },
    askAi,
    reveal: panels.reveal,
    revealRange: panels.revealRange,
    revealPdf: requests.revealPdf,
    closeTabs: panels.closeTabs,
    keepOpen: panels.keepOpen,
    openMarkdownPreview: panels.openMarkdownPreview,
    addSymbolPackage: mainDocument.addSymbolPackage,
    uploadImages: (imageFiles) => {
      if (!writable)
        return Promise.reject(
          new Error("You do not have permission to edit this project."),
        );
      return uploadProjectAssets({
        files,
        nodes: files.nodes.toArray,
        imageFiles,
      });
    },
    deleteNode: async (path) => {
      if (!writable)
        throw new Error("You do not have permission to edit this project.");
      const currentPaths = projectPaths(files.nodes.toArray);
      const entry = [...currentPaths].find(([, nodePath]) => nodePath === path);
      if (!entry) return;
      await files.nodes.delete(entry[0]).when("settled");
      await files.refresh();
    },
    addReference,
    registerEditor: panels.registerEditor,
    registerCommands: panels.registerCommands,
    reportCursor: panels.reportCursor,
    reportSyntax,
    subscribeAnalysis,
    reportGitBranch: git.reportBranch,
    reportGitFailure: git.reportFailure,
    ensureConverged: compilation.ensureConverged,
  } satisfies Omit<
    WorkspaceActions,
    "projectId" | "drafts" | "outline" | "syntaxProblems"
  >);
  const workspaceActions = useMemo<WorkspaceActions>(
    () => ({ projectId, drafts, outline, syntaxProblems: syntax, ...actions }),
    [projectId, drafts, outline, syntax, actions],
  );
  // texfolia.toml's [fmt] keys win over the project's formatting settings.
  const { formatting } = toolchain.settings;
  const formatSettings = useMemo(
    () => withFmtConfig(formatting, formatting.fmt),
    [formatting],
  );

  const { build, stale, converging, pdf, pdfSaveState } = compilation;
  const collaborationSnapshot = collaboration.snapshot;
  const scratchpadFile = scratchpad.file;
  const jump = panels.jump;
  const lintRules = toolchain.config?.lint?.rules;
  // Fields keep their identity until they change, so the state is new only
  // when one does, and the store then notifies only the components whose
  // selected slice changed.
  const state = useMemo<WorkspaceState>(
    () => ({
      collaboration: collaborationSnapshot,
      scratchpad: scratchpadFile,
      canWrite: writable,
      paths,
      main: mainFile,
      completion,
      labels,
      jump,
      comments,
      mentionCandidates,
      formatSettings,
      lintRules,
      build,
      stale,
      converging,
      pdf,
      pdfSaveState,
      synctex,
      pdfJump,
      problems,
      projectProblems,
    }),
    [
      collaborationSnapshot,
      scratchpadFile,
      writable,
      paths,
      mainFile,
      completion,
      labels,
      jump,
      comments,
      mentionCandidates,
      formatSettings,
      lintRules,
      build,
      stale,
      converging,
      pdf,
      pdfSaveState,
      synctex,
      pdfJump,
      problems,
      projectProblems,
    ],
  );
  const [store] = useState(() => createWorkspaceStore(state));
  useLayoutEffect(() => store.setState(state), [store, state]);

  const closeRightSidebar = useCallback(
    () => updateChrome({ rightOpen: false }),
    [updateChrome],
  );
  const previewRightWidth = useCallback((width: number) => {
    rightSidebarRef.current?.style.setProperty(
      "--right-sidebar-width",
      `${width}px`,
    );
  }, []);
  const commitRightWidth = useCallback(
    (rightWidth: number) => updateChrome({ rightWidth }),
    [updateChrome],
  );

  function onReady({ api: dock }: DockviewReadyEvent) {
    panels.connect(dock);
    for (const [id, value] of Object.entries(project.sourceContents)) {
      drafts.set(id, { value, savedValue: value });
      const path = paths.get(id);
      if (path) update(path, value);
    }
    panels.restore(dock, initialDock, persistLayout);
    setReady(true);
  }

  return (
    <ShortcutScope scope="workspace">
      <WorkspaceProvider actions={workspaceActions} store={store}>
        <SidebarProvider
          ref={container}
          className={cn(
            "h-svh min-h-0 flex-col overflow-hidden [--workspace-footer-height:2rem] [--workspace-header-height:2.5rem] **:data-[slot=sidebar-container]:transition-none **:data-[slot=sidebar-gap]:transition-none [&_[data-slot=sidebar-footer]]:p-0 [&_[data-slot=sidebar-group]]:p-0 [&_[data-slot=sidebar-menu]]:gap-0",
          )}
        >
          <WorkspaceDialogs
            settingsOpen={settingsOpen}
            references={references}
            knownKeys={() => readAnalysis().citations}
            palette={palette}
            commands={commands}
          />
          <WorkspaceMenu
            projectId={projectId}
            userId={userId}
            name={name}
            switchingProject={switchingProject}
            onSwitchProject={(targetId) => void switchProject(targetId)}
            canWrite={writable && ready}
            saving={sources.saving}
            compiling={compilation.compiling}
            compileAvailable={!!main}
            pdfAvailable={!!compiledPdfPath}
            pdfOpen={pdfOpen}
            onTogglePdf={togglePdf}
            editorAvailable={editing}
            insertAvailable={insertAvailable}
            scratchpadDisabled={!ready}
            onScratchpad={panels.openScratchpad}
            compileOnSave={compileSettings.onSave}
            onSave={save}
            onSaveOnly={saveOnly}
            onCompile={() => compile()}
            onCompileFull={() => compile({ full: true })}
            onClean={() => compile(true)}
            onCreate={(kind) => createRef.current?.start(kind)}
            onUpload={() => uploadRef.current?.open()}
            onExport={() => exportRef.current?.open()}
            onSettings={openSettings}
            onEditor={panels.runCommand}
            onSearch={openSearch}
            onQuickOpen={() => palette.open("files")}
            onCommandPalette={() => palette.open("commands")}
            onAddReference={() => addReference()}
            chrome={chrome}
            onChrome={updateChrome}
            onPanel={(view) =>
              updateChrome({ panelOpen: true, panelView: view })
            }
          />
          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <WorkspaceAgentsSidebar
              projectId={projectId}
              prompt={requests.assistantPrompt}
              chrome={chrome}
              onChrome={updateChrome}
            />
            <main
              id="main-content"
              tabIndex={-1}
              aria-label="Editor"
              className="bg-background flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden focus:outline-none"
            >
              {!ready && (
                <p role="status" className="border-b px-3 py-2 text-sm">
                  Loading server sources…
                </p>
              )}
              <div className="min-h-0 flex-1">
                <DockviewReact
                  className="isolate size-full"
                  theme={dockTheme}
                  components={dockComponents}
                  tabComponents={dockTabComponents}
                  defaultTabComponent={FileTab}
                  onReady={onReady}
                />
              </div>
              {chrome.panelOpen && (
                <WorkspacePanel
                  view={chrome.panelView}
                  height={chrome.panelHeight}
                  openedAt={openedAt}
                  onView={(panelView) => updateChrome({ panelView })}
                  onResize={(panelHeight) => updateChrome({ panelHeight })}
                  onClose={() => updateChrome({ panelOpen: false })}
                />
              )}
            </main>
            {chrome.rightOpen && (
              <SidebarResize
                side="right"
                width={chrome.rightWidth}
                onPreview={previewRightWidth}
                onResize={commitRightWidth}
              />
            )}
            <div
              ref={rightSidebarRef}
              hidden={!chrome.rightOpen}
              style={
                {
                  "--right-sidebar-width": `${chrome.rightWidth}px`,
                  width: "var(--right-sidebar-width)",
                } as CSSProperties
              }
              className="z-30 h-full min-w-0 shrink-0 max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:max-w-[85%] [&[hidden]]:hidden"
            >
              <ProjectSidebar
                name={name}
                nodes={nodes}
                activeId={activeId}
                ready={ready}
                open={chrome.rightOpen}
                onOpen={panels.openFile}
                onOpenGenerated={panels.openGenerated}
                sources={sources.sourceFiles}
                view={chrome.rightView}
                onClose={closeRightSidebar}
                createRef={createRef}
                uploadRef={uploadRef}
                exportRef={exportRef}
                searchRequest={requests.searchRequest}
              />
            </div>
          </div>
          <WorkspaceStatusBar
            chrome={chrome}
            onChrome={updateChrome}
            onTogglePanel={togglePanel}
            assistantAvailable={assistantAvailable}
            unresolvedCommentCount={
              comments.data?.threads.filter((thread) => !thread.resolvedAt)
                .length ?? 0
            }
            compileStatus={compilation.status}
            compileDisabled={!main || !writable || !ready || sources.saving}
            onCompile={() => compile()}
            words={main ? words : undefined}
            wordsExpected={Boolean(main)}
            onRevealWords={(path, line) => panels.reveal(path, line)}
            git={git.state}
            scratchpadDisabled={!ready}
            onScratchpad={panels.openScratchpad}
            paths={paths}
            onOpenFile={(nodeId) => {
              const node = nodes.find((item) => item.id === nodeId);
              if (node) panels.openFile(node, false);
            }}
            location={tabLocation(activeId, paths)}
            cursor={panels.cursor}
          />
        </SidebarProvider>
      </WorkspaceProvider>
    </ShortcutScope>
  );
}
