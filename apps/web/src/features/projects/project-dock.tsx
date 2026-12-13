import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/solid/resizable";
import { lazy, Loading, onCleanup, Show, untrack } from "solid-js";

import { Dock, type DockPanel } from "#/components/dock/dock";
import type { CollaborativeDocuments } from "#/features/collaboration/documents";
import { Editor } from "#/features/editor/editor";
import { PdfViewer } from "#/features/editor/pdf-viewer";
import { useProject } from "#/features/projects/project-provider";
import { SearchPanel } from "#/features/projects/search-panel";
import type { AccountSettingsStore } from "#/features/settings/settings.functions";

const FilePreview = lazy(() =>
  import("#/features/editor/file-preview").then(({ FilePreview }) => ({
    default: FilePreview,
  })),
);

function PreviewTab(props: {
  panel: DockPanel;
  documents: CollaborativeDocuments;
}) {
  const project = useProject();
  const isMarkdown = props.panel.component === "markdown";
  const sourceId = isMarkdown
    ? props.panel.id.slice("markdown:".length)
    : undefined;
  const path = () =>
    sourceId
      ? (project.filesById().get(sourceId)?.path ?? props.panel.id)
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
        url={sourceId ? undefined : project.outputUrl(path())}
      />
    </Loading>
  );
}

function EditorTab(props: {
  panel: DockPanel;
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
}) {
  const project = useProject();
  const file = () => project.filesById().get(props.panel.id);
  const path = () => file()?.path ?? props.panel.title;
  const isBinary = untrack(() => file()?.kind === "binary");

  if (!isBinary) {
    const release = props.documents.hold(props.panel.id);
    onCleanup(release);
  }

  const document = !isBinary ? props.documents.get(props.panel.id) : undefined;
  const source = `/api/sources/${project.id}/${props.panel.id}`;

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
                  toolchain={project.toolchain}
                  problems={project.problemsForPath(currentPath)}
                  onLocate={(line) => void project.showInPdf(currentPath, line)}
                  path={currentPath}
                  markdown={/\.(?:md|markdown)$/i.test(currentPath)}
                  onError={project.setStatus}
                  reveal={
                    project.state.reveal?.id === props.panel.id
                      ? project.state.reveal?.target
                      : undefined
                  }
                  onComment={
                    project.state.canComment
                      ? (selection) => {
                          project.setCommentSelection({
                            ...selection,
                            nodeId: props.panel.id,
                          });
                          project.setRightPanel("collaboration");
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
  const project = useProject();

  return (
    <Dock
      aria-label="Source editor"
      class="h-full min-h-0 min-w-0 flex-1"
      layout={project.layout()}
      onLayoutChange={project.setLayout}
      renderPanel={(panel) =>
        panel.component === "search" ? (
          <div class="h-full min-h-0 overflow-y-auto p-4">
            <SearchPanel
              sources={project.searchSources}
              reveal={project.revealSource}
            />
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

export function ProjectDock() {
  const project = useProject();

  return (
    <Resizable class="h-full min-h-0 min-w-0 flex-1">
      <ResizablePanel
        defaultSize={55}
        minSize={25}
        class="flex min-h-0 flex-col overflow-hidden p-0"
      >
        <Show
          when={project.session()}
          fallback={
            <div
              class="flex h-full min-h-0 min-w-0 flex-1 items-center justify-center"
              aria-label="Source editor"
            >
              Loading project…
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
      <Show when={project.preview.pdf()}>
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
                target={
                  project.syncTexUrl() ? project.state.pdfTarget : undefined
                }
                onLocate={
                  project.syncTexUrl() ? project.showInSource : undefined
                }
              />
            </ResizablePanel>
          </>
        )}
      </Show>
    </Resizable>
  );
}
