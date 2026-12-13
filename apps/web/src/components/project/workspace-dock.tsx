import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/solid/resizable";
import {
  createEffect,
  lazy,
  Loading,
  onCleanup,
  onSettled,
  Show,
  untrack,
} from "solid-js";

import { Editor } from "#/components/project/editor";
import { PdfViewer } from "#/components/project/pdf-viewer";
import { SearchPanel } from "#/components/project/search-panel";
import { useWorkspace } from "#/components/project/workspace-context";
import {
  addDockPanel,
  createEmptyDockLayout,
  Dock,
  type DockLayout,
  type DockPanel,
} from "#/components/ui/dock";
import type { CollaborativeDocuments } from "#/features/collaboration/documents";
import type { AccountSettingsStore } from "#/features/settings/settings.functions";
import { debounce } from "#/features/workspace/debounce";
import {
  parseWorkspaceDock,
  readWorkspaceLayout,
  workspaceLayoutKey,
  writeWorkspaceLayout,
} from "#/features/workspace/workspace-layout";

const FilePreview = lazy(() =>
  import("#/components/project/file-preview").then(({ FilePreview }) => ({
    default: FilePreview,
  })),
);

function PreviewTab(props: {
  panel: DockPanel;
  documents: CollaborativeDocuments;
}) {
  const ws = useWorkspace();
  const isMarkdown = props.panel.component === "markdown";
  const sourceId = isMarkdown
    ? props.panel.id.slice("markdown:".length)
    : undefined;
  const path = () =>
    sourceId
      ? (ws.filesById().get(sourceId)?.path ?? props.panel.id)
      : props.panel.id.slice("out:".length);

  if (sourceId) {
    const release = props.documents.hold(sourceId);
    onCleanup(release);
  }
  const file = sourceId ? props.documents.get(sourceId) : undefined;

  return (
    <Loading fallback={<p class="p-4">Loading preview…</p>}>
      <FilePreview
        path={path()}
        file={file}
        url={sourceId ? undefined : ws.outputUrl(path())}
      />
    </Loading>
  );
}

function EditorTab(props: {
  panel: DockPanel;
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
}) {
  const ws = useWorkspace();
  const file = () => ws.filesById().get(props.panel.id);
  const path = () => file()?.path ?? props.panel.title;
  const isBinary = untrack(() => file()?.kind === "binary");

  if (!isBinary) {
    const release = props.documents.hold(props.panel.id);
    onCleanup(release);
  }

  const document = !isBinary ? props.documents.get(props.panel.id) : undefined;
  const source = `/api/sources/${ws.project.id}/${props.panel.id}`;

  return (
    <section class="flex h-full min-h-0 flex-col" aria-label={`File ${path()}`}>
      <Show
        when={!isBinary}
        fallback={
          <Loading fallback={<p class="p-4">Loading file…</p>}>
            <FilePreview path={path()} url={source} />
          </Loading>
        }
      >
        <Show when={document}>
          {(currentDocument) => (
            <Show when={path()} keyed>
              {(currentPath) => (
                <Editor
                  file={currentDocument()}
                  preferences={props.preferences}
                  toolchain={ws.project.toolchain}
                  problems={ws.problemsForPath(currentPath)}
                  onLocate={(line) => void ws.showInPdf(currentPath, line)}
                  path={currentPath}
                  markdown={/\.(?:md|markdown)$/i.test(currentPath)}
                  onError={ws.setStatus}
                  reveal={
                    ws.reveal()?.id === props.panel.id
                      ? ws.reveal()?.target
                      : undefined
                  }
                  onComment={
                    ws.canComment()
                      ? (selection) => {
                          ws.setCommentSelection({
                            ...selection,
                            nodeId: props.panel.id,
                          });
                          ws.setRightPanel("collaboration");
                        }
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

function DockHost(props: {
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
}) {
  const ws = useWorkspace();

  const legacyKey = workspaceLayoutKey(ws.project.userId, ws.project.id);
  const key = `${legacyKey}:solid`;
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(key) ?? localStorage.getItem(legacyKey);
  } catch {
    // Local storage can be disabled by the browser.
  }
  const { chrome, dock: savedDock } = readWorkspaceLayout(saved);
  const initialNodes = untrack(() =>
    ws.files().map(({ id, path, kind }) => ({ id, name: path, kind })),
  );
  const initialFiles = untrack(() => ws.filesById());

  let initialLayout: DockLayout =
    parseWorkspaceDock(savedDock, initialNodes, (id, component) => {
      if (component === "generated" || component === "search") return false;
      if (component === "markdown")
        return !initialFiles.has(id.slice("markdown:".length));
      return !initialFiles.has(id);
    }) ?? createEmptyDockLayout();

  if (!initialLayout.root) {
    const firstId = ws.project.mainFile?.id ?? initialNodes[0]?.id;
    const first = firstId ? initialFiles.get(firstId) : undefined;
    if (first) {
      initialLayout = addDockPanel(initialLayout, {
        id: first.id,
        title: first.path,
        component: "editor",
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

  onSettled(() => {
    window.addEventListener("pagehide", flush);
    ws.setSelected(initialLayout.activePanelId ?? undefined);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  });

  createEffect(
    () => ws.files(),
    (files) => {
      for (const file of files) {
        const panel = ws.dock.getPanel(file.id);
        if (panel && panel.title !== file.path) {
          ws.dock.setPanelTitle(file.id, file.path);
        }
      }
    },
  );

  return (
    <Dock
      aria-label="Source editor"
      class="h-full min-h-0 min-w-0 flex-1"
      controller={ws.dock}
      defaultLayout={initialLayout}
      onLayoutChange={(next) => {
        latestLayout = next;
        save.schedule();
      }}
      onActivePanelChange={(panelId) => ws.setSelected(panelId ?? undefined)}
      renderPanel={(panel) =>
        panel.component === "search" ? (
          <div class="h-full min-h-0 overflow-y-auto p-4">
            <SearchPanel sources={ws.searchSources} reveal={ws.revealSource} />
          </div>
        ) : panel.component === "generated" ||
          panel.component === "markdown" ? (
          <PreviewTab panel={panel} documents={props.documents} />
        ) : (
          <EditorTab
            panel={panel}
            documents={props.documents}
            preferences={props.preferences}
          />
        )
      }
    />
  );
}

export function WorkspaceDock() {
  const ws = useWorkspace();

  return (
    <Resizable class="h-full min-h-0 min-w-0 flex-1">
      <ResizablePanel
        defaultSize={55}
        minSize={25}
        class="flex min-h-0 flex-col overflow-hidden p-0"
      >
        <Show
          when={ws.session()}
          fallback={
            <div
              class="flex h-full min-h-0 min-w-0 flex-1 items-center justify-center"
              aria-label="Source editor"
            >
              Loading workspace…
            </div>
          }
        >
          {(session) => (
            <DockHost
              documents={session().documents}
              preferences={session().preferences}
            />
          )}
        </Show>
      </ResizablePanel>
      <Show when={ws.preview.pdf()}>
        {(pdf) => (
          <>
            <ResizableHandle aria-label="Resize PDF preview" />
            <ResizablePanel
              defaultSize={45}
              minSize={20}
              class="flex min-h-0 flex-col overflow-auto p-3"
            >
              <PdfViewer
                pdf={pdf()}
                target={ws.syncTexUrl() ? ws.pdfTarget() : undefined}
                onLocate={ws.syncTexUrl() ? ws.showInSource : undefined}
              />
            </ResizablePanel>
          </>
        )}
      </Show>
    </Resizable>
  );
}
