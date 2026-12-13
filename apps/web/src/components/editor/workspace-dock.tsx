import {
  createEffect,
  createMemo,
  createSignal,
  lazy,
  Loading,
  onCleanup,
  onSettled,
  Show,
  untrack,
} from "solid-js";

import { ProjectDocument } from "#/components/editor/document";
import type { SourceReveal } from "#/components/editor/source-editor";
import {
  addDockPanel,
  createDockController,
  createEmptyDockLayout,
  Dock,
  type DockLayout,
  type DockPanel,
} from "#/components/ui/dock";
import type { CollaborativeDocuments } from "#/lib/collaboration/documents";
import { scratchpadId } from "#/lib/collaboration/protocol";
import type { FileDiagnostic } from "#/lib/editor/latex/analysis/analysis";
import type { CommentSelection } from "#/lib/projects/comments";
import type { WorkspaceProject } from "#/lib/projects/load";
import type { AccountSettingsStore } from "#/lib/settings/settings.functions";
import { imageType } from "#/lib/storage";
import type { WorkspaceDockActions } from "#/lib/workspace/create-workspace";
import { debounce } from "#/lib/workspace/debounce";
import {
  parseWorkspaceDock,
  readWorkspaceLayout,
  workspaceLayoutKey,
  writeWorkspaceLayout,
} from "#/lib/workspace/workspace-layout";

const ArtifactPreview = lazy(() =>
  import("#/components/editor/artifact-preview").then(
    ({ ArtifactPreview }) => ({
      default: ArtifactPreview,
    }),
  ),
);

type WorkspaceFile = WorkspaceProject["documents"][number];

const scratchpadFile: WorkspaceFile = {
  id: scratchpadId,
  kind: "text",
  path: "Scratchpad",
};

function PreviewPanel(props: {
  panel: DockPanel;
  filesById: () => Map<string, WorkspaceFile>;
  documents: CollaborativeDocuments;
  outputUrl: (path: string) => string | undefined;
}) {
  const isMarkdown = props.panel.component === "markdown";
  const sourceId = isMarkdown
    ? props.panel.id.slice("markdown:".length)
    : undefined;
  const path = () =>
    sourceId
      ? (props.filesById().get(sourceId)?.path ?? props.panel.id)
      : props.panel.id.slice("out:".length);

  if (sourceId) {
    const release = props.documents.hold(sourceId);
    onCleanup(release);
  }
  const file = sourceId ? props.documents.get(sourceId) : undefined;

  return (
    <section
      class="flex h-full min-h-0 flex-col overflow-auto"
      aria-label={`Preview ${path()}`}
    >
      <Loading fallback={<p class="p-4">Loading preview…</p>}>
        <ArtifactPreview
          path={path()}
          file={file}
          url={sourceId ? undefined : props.outputUrl(path())}
        />
      </Loading>
    </section>
  );
}

function BinaryFilePanel(props: { source: string; path: () => string }) {
  return (
    <div class="grid gap-3 overflow-auto p-4">
      <a
        class="underline"
        href={props.source}
        download={props.path().split("/").at(-1)}
      >
        Download {props.path()}
      </a>
      <Show when={imageType(props.path())}>
        <img class="max-w-full" src={props.source} alt={props.path()} />
      </Show>
    </div>
  );
}

function EditorPanel(props: {
  panel: DockPanel;
  project: WorkspaceProject;
  filesById: () => Map<string, WorkspaceFile>;
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
  onError: (message: string) => void;
  onComment: (selection: CommentSelection) => void;
  canComment: () => boolean;
  problems: (path: string) => readonly FileDiagnostic[];
  locate: (path: string, line: number) => void;
  reveal: () => { id: string; target: SourceReveal } | undefined;
}) {
  const file = () => props.filesById().get(props.panel.id);
  const path = () => file()?.path ?? props.panel.title;
  const isBinary = untrack(() => file()?.kind === "binary");

  if (!isBinary) {
    const release = props.documents.hold(props.panel.id);
    onCleanup(release);
  }

  const document = !isBinary ? props.documents.get(props.panel.id) : undefined;
  const source = `/api/sources/${props.project.id}/${props.panel.id}`;

  return (
    <section
      class="flex h-full min-h-0 flex-col"
      aria-label={`File ${path()}`}
    >
      <Show
        when={!isBinary}
        fallback={<BinaryFilePanel source={source} path={path} />}
      >
        <Show when={document}>
          {(currentDocument) => (
            <Show when={path()} keyed>
              {(currentPath) => (
                <ProjectDocument
                  file={currentDocument()}
                  preferences={props.preferences}
                  toolchain={props.project.toolchain}
                  problems={props.problems(currentPath)}
                  onLocate={(line) => props.locate(currentPath, line)}
                  path={currentPath}
                  markdown={
                    props.panel.id === scratchpadId ||
                    /\.(?:md|markdown)$/i.test(currentPath)
                  }
                  onError={props.onError}
                  reveal={
                    props.reveal()?.id === props.panel.id
                      ? props.reveal()?.target
                      : undefined
                  }
                  onComment={
                    props.panel.id !== scratchpadId && props.canComment()
                      ? (selection) =>
                          props.onComment({
                            ...selection,
                            nodeId: props.panel.id,
                          })
                      : undefined
                  }
                />
              )}
            </Show>
          )}
        </Show>
      </Show>
    </section>
  );
}

export function WorkspaceDock(props: {
  project: WorkspaceProject;
  files: WorkspaceFile[];
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
  onActive: (id: string | undefined) => void;
  onError: (message: string) => void;
  onComment: (selection: CommentSelection) => void;
  canComment: () => boolean;
  problems: (path: string) => readonly FileDiagnostic[];
  locate: (path: string, line: number) => void;
  outputUrl: (path: string) => string | undefined;
  onHandle?: (handle: WorkspaceDockActions | undefined) => void;
}) {
  const controller = createDockController();
  const [reveal, setReveal] = createSignal<{
    id: string;
    target: SourceReveal;
  }>();

  const filesById = createMemo(
    () =>
      new Map<string, WorkspaceFile>(
        [...props.files, scratchpadFile].map((item) => [item.id, item]),
      ),
  );

  const legacyKey = workspaceLayoutKey(props.project.userId, props.project.id);
  const key = `${legacyKey}:solid`;
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(key) ?? localStorage.getItem(legacyKey);
  } catch {
    // Local storage can be disabled by the browser.
  }
  const { chrome, dock: savedDock } = readWorkspaceLayout(saved);
  const initialNodes = untrack(() =>
    props.files.map(({ id, path, kind }) => ({
      id,
      name: path,
      kind,
    })),
  );
  const initialFiles = untrack(() => filesById());

  let initialLayout: DockLayout =
    parseWorkspaceDock(savedDock, initialNodes, (id, component) => {
      if (component === "generated") return false;
      if (component === "markdown")
        return !initialFiles.has(id.slice("markdown:".length));
      return !initialFiles.has(id);
    }) ?? createEmptyDockLayout();

  if (!initialLayout.root) {
    const firstId = props.project.mainFile?.id ?? initialNodes[0]?.id;
    const first = firstId ? initialFiles.get(firstId) : undefined;
    if (first) {
      initialLayout = addDockPanel(initialLayout, {
        id: first.id,
        title: first.path,
        component: first.id === scratchpadId ? "scratchpad" : "editor",
        params: { node: { id: first.id, name: first.path, kind: first.kind } },
      });
    }
  }

  let latestLayout = initialLayout;
  const save = debounce(
    () => writeWorkspaceLayout(key, chrome, latestLayout),
    200,
  );
  const flush = () => save.flush();

  function open(id: string) {
    const item = filesById().get(id);
    if (!item) return;
    if (controller.getPanel(id)) {
      controller.activatePanel(id);
      return;
    }
    controller.openPanel({
      id,
      title: item.path,
      component: id === scratchpadId ? "scratchpad" : "editor",
      params: { node: { id, name: item.path, kind: item.kind } },
    });
  }

  function openPreview(
    id: string,
    path: string,
    component: "markdown" | "generated",
  ) {
    if (controller.getPanel(id)) {
      controller.activatePanel(id);
      return;
    }
    controller.openPanel({
      id,
      component,
      title: path,
      params: { path },
    });
  }

  const handle: WorkspaceDockActions = {
    open,
    openOutput(path: string) {
      openPreview(`out:${path}`, path, "generated");
    },
    previewSource(id: string) {
      const file = filesById().get(id);
      if (file) {
        openPreview(`markdown:${id}`, `Preview ${file.path}`, "markdown");
      }
    },
    reveal(id: string, target: SourceReveal) {
      setReveal({ id, target });
      open(id);
    },
  };

  onSettled(() => {
    window.addEventListener("pagehide", flush);
    props.onHandle?.(handle);
    props.onActive(initialLayout.activePanelId ?? undefined);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
      props.onHandle?.(undefined);
    };
  });

  createEffect(
    () => props.files,
    (files) => {
      for (const file of files) {
        const panel = controller.getPanel(file.id);
        if (panel && panel.title !== file.path) {
          controller.setPanelTitle(file.id, file.path);
        }
      }
    },
  );

  return (
    <Dock
      aria-label="Source editor"
      class="bg-background h-full min-h-0 min-w-0 flex-1"
      controller={controller}
      defaultLayout={initialLayout}
      onLayoutChange={(next) => {
        latestLayout = next;
        save.schedule();
      }}
      onActivePanelChange={(panelId) => props.onActive(panelId ?? undefined)}
      renderPanel={(panel) =>
        panel.component === "generated" || panel.component === "markdown" ? (
          <PreviewPanel
            panel={panel}
            filesById={filesById}
            documents={props.documents}
            outputUrl={props.outputUrl}
          />
        ) : (
          <EditorPanel
            panel={panel}
            project={props.project}
            filesById={filesById}
            documents={props.documents}
            preferences={props.preferences}
            onError={props.onError}
            onComment={props.onComment}
            canComment={props.canComment}
            problems={props.problems}
            locate={props.locate}
            reveal={reveal}
          />
        )
      }
    />
  );
}
