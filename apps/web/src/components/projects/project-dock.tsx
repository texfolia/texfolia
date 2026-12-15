import { lazy, Loading, onSettled, Show, untrack } from "solid-js";

import { Editor } from "~/components/editor/editor";
import { SearchPanel } from "~/components/projects/search-panel";
import { Button } from "~/components/ui/button";
import { Dock, type DockPanel } from "~/components/ui/dock/dock";
import type { CollaborativeDocuments } from "~/features/collaboration/documents";
import { fileProfile } from "~/features/editor/file-profile";
import type { AccountSettingsStore } from "~/features/settings/settings.functions";
import { useProject } from "~/providers/project-provider";

const FilePreview = lazy(() =>
  import("~/components/editor/file-preview").then(({ FilePreview }) => ({
    default: FilePreview,
  })),
);

function ProjectDockPanel(props: {
  panel: DockPanel;
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
}) {
  const project = useProject();
  const panel = props.panel;
  const generated = panel.component === "generated";
  const preview = panel.component === "preview";
  const search = panel.component === "search";
  const id = preview ? panel.id.slice("preview:".length) : panel.id;
  const file = () => project.filesById().get(id);
  const path = () =>
    generated ? panel.id.slice("out:".length) : (file()?.path ?? panel.title);
  const compiled = () => generated && path() === project.preview.path();
  const binary = untrack(() => file()?.kind === "binary");
  const editableSource = !generated && !search && !binary;
  if (editableSource) onSettled(() => props.documents.hold(id));
  const document = () =>
    editableSource ? project.openDocuments().get(id) : undefined;
  const url = () =>
    generated
      ? project.outputUrl(path())
      : binary
        ? `/api/sources/${project.id}/${id}`
        : undefined;

  return (
    <section
      class="flex h-full min-h-0 flex-col"
      aria-label={search ? "Search" : `File ${path()}`}
      onFocusIn={() =>
        project.setFileSelection(file() || generated ? [id] : [])
      }
    >
      <Show
        when={!search}
        fallback={
          <div class="h-full min-h-0 overflow-y-auto p-4">
            <SearchPanel
              sources={project.searchSources}
              reveal={project.revealSource}
            />
          </div>
        }
      >
        <Show
          when={!editableSource || document()}
          fallback={
            <p class="p-3 text-sm" role="status">
              Waiting for {path()}…
            </p>
          }
        >
          <Show
            when={!preview && document()}
            fallback={
              <Loading fallback={<p class="p-4">Loading preview…</p>}>
                <FilePreview
                  path={path()}
                  profile={fileProfile(path())}
                  file={document()}
                  url={compiled() ? undefined : url()}
                  pdf={compiled() ? project.preview.pdf() : undefined}
                  target={
                    compiled() && project.syncTexUrl()
                      ? project.state.pdfTarget
                      : undefined
                  }
                  onLocate={
                    compiled() && project.syncTexUrl()
                      ? project.showInSource
                      : undefined
                  }
                />
              </Loading>
            }
          >
            {(currentDocument) => (
              <Show when={path()} keyed>
                {(currentPath) => (
                  <Editor
                    file={currentDocument()}
                    savedText={project.savedText(id)}
                    preferences={props.preferences}
                    toolchain={project.toolchain}
                    problems={project.problemsForPath(currentPath)}
                    onLocate={(line) =>
                      void project.showInPdf(currentPath, line)
                    }
                    path={currentPath}
                    profile={fileProfile(currentPath)}
                    completion={project.completion}
                    onProblems={() => project.showBottomPanel("problems")}
                    publishSyntax={(items) =>
                      project.publishSyntax(currentPath, items)
                    }
                    onError={project.setStatus}
                    reveal={
                      project.state.reveal?.id === props.panel.id
                        ? project.state.reveal?.target
                        : undefined
                    }
                  />
                )}
              </Show>
            )}
          </Show>
        </Show>
      </Show>
    </section>
  );
}

export function ProjectDock() {
  const project = useProject();

  return (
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
        <Dock
          aria-label="Source editor"
          class="h-full min-h-0 min-w-0 flex-1"
          layout={project.layout()}
          stacked={project.compact()}
          onLayoutChange={project.setLayout}
          empty={
            <div class="flex h-full min-w-0 flex-col items-center justify-center gap-3 p-6 text-sm">
              <Show when={project.mainFile()}>
                {(file) => (
                  <Button
                    variant="outline"
                    class="max-w-full"
                    onClick={() => project.openFile(file().id)}
                  >
                    <span class="truncate">Open {file().path}</span>
                  </Button>
                )}
              </Show>
              <Show
                when={project.state.rightPanel !== "project"}
                fallback={
                  <p class="text-muted-foreground">
                    Select a file in the project tree.
                  </p>
                }
              >
                <Button
                  variant="ghost"
                  onClick={() => project.setRightPanel("project")}
                >
                  Browse project files
                </Button>
              </Show>
            </div>
          }
          renderPanel={(panel) => (
            <ProjectDockPanel
              panel={panel}
              documents={session().documents}
              preferences={session().preferences}
            />
          )}
        />
      )}
    </Show>
  );
}
