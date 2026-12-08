import type { FileDiagnostic } from "@texfolia/latex";
import { Button } from "@texfolia/ui/components/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@texfolia/ui/components/context-menu";
import { toast } from "@texfolia/ui/components/toast";
import { cn } from "cn";
import {
  DockviewDefaultTab,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import {
  memo,
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import { problemPrompt, selectionPrompt } from "#/lib/ai/editor";
import { isIncludePath } from "#/lib/editor/latex/analysis/analysis";
import type { ProjectNode } from "#/lib/projects/project.functions";
import { downloadFile, fetchSource, sourceUrl } from "#/lib/storage/browser";
import { useProjectFiles } from "#/lib/workspace/project-files-provider";
import {
  useWorkspace,
  useWorkspaceActions,
} from "#/lib/workspace/workspace-provider";
import type { FilePanelParams } from "#/routes/project/$projectId/-hooks/use-dock-panels";
import type { EditorComments } from "#/routes/project/$projectId/-hooks/use-editor-comments";

import { BinaryPreview } from "./binary-preview";
import { DocumentEditor } from "./document-editor";
import { GeneratedFile } from "./generated-file";
import type { FloatInsertContext } from "./insert-float";
import { lazyPanel } from "./lazy-panel";
import type { MarkdownPreviewParams } from "./markdown-preview";
import type { SymbolPreambleSource } from "./symbol-palette";

const MarkdownPreview = lazyPanel<IDockviewPanelProps<MarkdownPreviewParams>>(
  "The Markdown preview",
  async () => {
    const { MarkdownPreview } = await import("./markdown-preview");
    return MarkdownPreview;
  },
);

// Tiptap and ProseMirror load only when the scratchpad opens.
const ScratchpadEditor = lazyPanel<IDockviewPanelProps>(
  "The scratchpad",
  async () => {
    const { ScratchpadEditor } = await import("./scratchpad-editor");
    return ScratchpadEditor;
  },
);

const noProblems: FileDiagnostic[] = [];

function FileEditor({
  params,
  api: panelApi,
}: IDockviewPanelProps<FilePanelParams>) {
  return <FileEditorContent node={params.node} panelApi={panelApi} />;
}

// The tab's other parameters, such as its unsaved mark set by the first edit,
// don't render the editor.
const FileEditorContent = memo(function FileEditorContent({
  node,
  panelApi,
}: {
  node: ProjectNode;
  panelApi: IDockviewPanelProps["api"];
}) {
  const actions = useWorkspaceActions();
  const { drafts } = actions;
  const nodeId = node.id;
  // Each editor selects only its own file's slices, so edits, problems and
  // jumps in other files do not render it.
  const {
    paths,
    labels,
    comments,
    main,
    canWrite,
    completion,
    formatSettings,
    lintRules,
  } = useWorkspace(
    ({
      paths,
      labels,
      comments,
      main,
      canWrite,
      completion,
      formatSettings,
      lintRules,
    }) => ({
      paths,
      labels,
      comments,
      main,
      canWrite,
      completion,
      formatSettings,
      lintRules,
    }),
  );
  const path = paths.get(nodeId) ?? node.name;
  const hasSyncTex = useWorkspace((state) => !!state.synctex);
  const problems = useWorkspace(
    (state) => state.problems.get(path) ?? noProblems,
  );
  const collaboration = useWorkspace((state) =>
    state.collaboration.get(nodeId),
  );
  const jump = useWorkspace((state) =>
    state.jump?.id === nodeId ? state.jump : undefined,
  );
  const mainLoaded = useSyncExternalStore(
    drafts.subscribe,
    () => !!main && drafts.has(main.id),
  );
  // The palette reads the main file's preamble, also while it is being edited.
  const preamble = useMemo<SymbolPreambleSource | undefined>(
    () =>
      main && mainLoaded
        ? {
            filename: main.path,
            subscribe: drafts.subscribe,
            getSource: () => drafts.get(main.id)?.value ?? "",
            addPackage: actions.addSymbolPackage,
          }
        : undefined,
    [main, mainLoaded, drafts, actions],
  );
  const openPreview = useCallback(
    () => actions.openMarkdownPreview(nodeId),
    [actions, nodeId],
  );
  // Kept while edits make the PDF out of date, which only disables it.
  const revealPdf = useCallback(
    (line: number) => actions.revealPdf(path, line),
    [actions, path],
  );
  const floats = useMemo<FloatInsertContext>(
    () => ({
      images: [...paths.values()].filter((projectPath) =>
        isIncludePath("includegraphics", projectPath),
      ),
      labels,
      subscribeLabels: actions.subscribeAnalysis,
      mainPath: main?.path,
    }),
    [paths, labels, actions, main?.path],
  );
  const threads = comments.data?.threads;
  const openThreads = useMemo(
    () =>
      threads?.filter(
        (thread) => thread.nodeId === nodeId && !thread.resolvedAt,
      ),
    [threads, nodeId],
  );
  const editorComments = useMemo<EditorComments | undefined>(
    () =>
      openThreads
        ? {
            threads: openThreads,
            activeId: comments.activeId,
            onSelect: (id) => comments.selectThread(id, true),
            onAdd: comments.data?.canComment
              ? (anchor) => comments.startComment({ ...anchor, nodeId })
              : undefined,
          }
        : undefined,
    [comments, openThreads, nodeId],
  );
  if (node.kind === "binary") return <BinaryFile node={node} />;
  return (
    <DocumentEditor
      id={nodeId}
      panelApi={panelApi}
      file={collaboration}
      preloadedContent={drafts.get(nodeId)?.value}
      canWrite={canWrite}
      filename={node.name}
      completion={completion}
      problems={problems}
      onSyntaxProblems={(problems) => actions.reportSyntax(path, problems)}
      onAddReference={actions.addReference}
      onAskAi={(selection) => actions.askAi(selectionPrompt(path, selection))}
      onFixWithAi={(problem) =>
        actions.askAi(problemPrompt({ path, ...problem }))
      }
      onUploadImages={actions.uploadImages}
      jump={jump}
      formatSettings={formatSettings}
      lintRules={lintRules}
      preamble={preamble}
      floats={floats}
      onRevealPdf={hasSyncTex ? revealPdf : undefined}
      onOpenPreview={openPreview}
      comments={editorComments}
    />
  );
});

function BinaryFile({ node }: { node: ProjectNode }) {
  const { projectId } = useWorkspaceActions();
  const files = useProjectFiles();
  const version = useSyncExternalStore(
    files.subscribe,
    () => files.sourceVersions[node.id]?.objectKey,
  );
  const [downloading, setDownloading] = useState(false);
  const url = sourceUrl(projectId, node.id);
  async function download() {
    setDownloading(true);
    try {
      const response = await fetchSource(projectId, node.id, node.name);
      downloadFile(await response.blob(), node.name);
    } catch {
      toast.add({
        title: `Could not download “${node.name}”`,
        description: "The file could not be downloaded. Try again when online.",
        type: "error",
      });
    } finally {
      setDownloading(false);
    }
  }
  return (
    <BinaryPreview
      url={url}
      name={node.name}
      version={version ?? undefined}
      fallback={
        <div className="flex flex-col gap-3 p-4 text-sm">
          <p className="text-muted-foreground">
            Preview is not available for this file type.
          </p>
          <Button
            className="self-start"
            variant="ghost"
            disabled={downloading}
            onClick={() => void download()}
          >
            {downloading ? "Downloading…" : "Download file"}
          </Button>
        </div>
      }
    />
  );
}

// Unsaved files show a dot in the close button's place, so marking a tab
// never changes its width or moves the button. Hovering the tab or focusing
// it from the keyboard brings the close button back.
const unsavedTab = cn(
  "[&_.dv-default-tab-action]:visible [&_.dv-default-tab-action]:relative",
  "[&_.dv-default-tab-action>*]:invisible",
  "[&_.dv-default-tab-action]:after:absolute [&_.dv-default-tab-action]:after:inset-0 [&_.dv-default-tab-action]:after:m-auto [&_.dv-default-tab-action]:after:size-2 [&_.dv-default-tab-action]:after:rounded-full [&_.dv-default-tab-action]:after:bg-current",
  "hover:[&_.dv-default-tab-action]:after:hidden hover:[&_.dv-default-tab-action>*]:visible",
  "in-[.dv-tab:focus-visible]:[&_.dv-default-tab-action]:after:hidden in-[.dv-tab:focus-visible]:[&_.dv-default-tab-action>*]:visible",
);

export function FileTab(
  props: IDockviewPanelHeaderProps<{ preview?: boolean; dirty?: boolean }>,
) {
  const { keepOpen, closeTabs } = useWorkspaceActions();
  return (
    <ContextMenu>
      <ContextMenuTrigger
        render={<div />}
        className={cn(
          "h-full",
          props.params.preview ? "italic" : "not-italic",
          props.params.dirty && unsavedTab,
        )}
      >
        <DockviewDefaultTab
          {...props}
          onDoubleClick={() => keepOpen(props.api.id)}
        />
        {props.params.dirty && (
          <span className="sr-only">, unsaved changes</span>
        )}
      </ContextMenuTrigger>
      <ContextMenuContent>
        {props.params.preview && (
          <ContextMenuItem onClick={() => keepOpen(props.api.id)}>
            Keep open
          </ContextMenuItem>
        )}
        <ContextMenuItem onClick={() => closeTabs(props.api.id, "one")}>
          Close
        </ContextMenuItem>
        <ContextMenuItem onClick={() => closeTabs(props.api.id, "others")}>
          Close others
        </ContextMenuItem>
        <ContextMenuItem onClick={() => closeTabs(props.api.id, "all")}>
          Close all
        </ContextMenuItem>
        <ContextMenuItem onClick={() => closeTabs(props.api.id, "right")}>
          Close to the right
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

export const dockComponents = {
  editor: FileEditor,
  generated: GeneratedFile,
  markdown: MarkdownPreview,
  scratchpad: ScratchpadEditor,
  // Restores layouts saved while Problems was a dock tab; the tab is removed.
  problems: () => null,
};
export const dockTabComponents = { file: FileTab };
