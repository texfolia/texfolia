import {
  Bot,
  Files,
  FileText,
  GitBranch,
  ListTree,
  MessageSquareText,
  MessagesSquare,
  Search,
  Settings,
} from "@lucide/solid";
import {
  lazy,
  Loading,
  Match,
  onSettled,
  Show,
  Switch,
  untrack,
} from "solid-js";

import { AgentPanel } from "~/components/ai/agent-panel";
import { Editor } from "~/components/editor/editor";
import { OutlinePanel } from "~/components/editor/outline-panel";
import { GitPanel } from "~/components/git/git-panel";
import { ProjectFilesPanel } from "~/components/projects/project-files-panel";
import { ProjectThreadsPanel } from "~/components/projects/project-threads-panel";
import { SearchPanel } from "~/components/projects/search-panel";
import { ReviewPanel } from "~/components/review/review-panel";
import { ProjectSettingsPanel } from "~/components/settings/project-settings-panel";
import { Button } from "~/components/ui/button";
import { Dock, type DockPanel } from "~/components/ui/dock/dock";
import type { CollaborativeDocuments } from "~/lib/collaboration/documents";
import { fileProfile } from "~/lib/editor/file-profile";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";
import {
  isToolPanelId,
  type ToolPanelId,
  useProject,
} from "~/providers/project-provider";

const FilePreview = lazy(() =>
  import("~/components/editor/file-preview").then(({ FilePreview }) => ({
    default: FilePreview,
  })),
);

const toolIcons: Record<ToolPanelId, typeof FileText> = {
  chats: MessagesSquare,
  agent: Bot,
  search: Search,
  outline: ListTree,
  git: GitBranch,
  review: MessageSquareText,
  project: Files,
  settings: Settings,
};

function DockTabIcon(props: { panel: DockPanel }) {
  const Icon = isToolPanelId(props.panel.component)
    ? toolIcons[props.panel.component]
    : FileText;
  return (
    <Icon
      aria-hidden="true"
      class="size-3.5 shrink-0 opacity-70"
      strokeWidth={1.75}
    />
  );
}

function ProjectDockPanel(props: {
  panel: DockPanel;
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
}) {
  const project = useProject();
  const panel = props.panel;
  const toolPanel = isToolPanelId(panel.component) ? panel.component : null;
  const generated = panel.component === "generated";
  const preview = panel.component === "preview";
  const id = preview ? panel.id.slice("preview:".length) : panel.id;
  const file = () => project.filesById().get(id);
  const path = () =>
    generated ? panel.id.slice("out:".length) : (file()?.path ?? panel.title);
  const compiled = () => generated && path() === project.preview.path();
  const binary = untrack(() => file()?.kind === "binary");
  const editableSource = !toolPanel && !generated && !binary;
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
      aria-label={toolPanel ? panel.title : `File ${path()}`}
      onFocusIn={() =>
        project.setFileSelection(
          !toolPanel && (file() || generated) ? [id] : [],
        )
      }
    >
      <Show
        when={!toolPanel}
        fallback={
          <Switch>
            <Match when={toolPanel === "chats"}>
              <ProjectThreadsPanel />
            </Match>
            <Match when={toolPanel === "agent"}>
              <AgentPanel
                projectId={project.id}
                userId={project.userId}
                canReview={project.state.canReview}
                canWrite={project.state.canWrite}
                beforeSend={project.saveSources}
              />
            </Match>
            <Match when={toolPanel === "search"}>
              <div class="h-full min-h-0 overflow-y-auto p-4">
                <SearchPanel
                  sources={project.searchSources}
                  reveal={project.revealSource}
                />
              </div>
            </Match>
            <Match when={toolPanel === "outline"}>
              <div class="flex h-full min-h-0 flex-col overflow-y-auto p-3">
                <OutlinePanel />
              </div>
            </Match>
            <Match when={toolPanel === "git"}>
              <div class="flex h-full min-h-0 flex-col overflow-y-auto p-3">
                <GitPanel
                  projectId={project.id}
                  canWrite={project.state.canWrite}
                  onChanged={project.refreshFiles}
                  beforeChange={project.saveSources}
                />
              </div>
            </Match>
            <Match when={toolPanel === "review"}>
              <div class="flex h-full min-h-0 flex-col overflow-y-auto p-3">
                <ReviewPanel />
              </div>
            </Match>
            <Match when={toolPanel === "project"}>
              <ProjectFilesPanel />
            </Match>
            <Match when={toolPanel === "settings"}>
              <ProjectSettingsPanel />
            </Match>
          </Switch>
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
          aria-label="Workspace dock"
        >
          Loading project…
        </div>
      }
    >
      {(session) => (
        <Dock
          aria-label="Workspace dock"
          class="h-full min-h-0 min-w-0 flex-1"
          layout={project.layout()}
          stacked={project.compact()}
          onLayoutChange={project.setLayout}
          renderTabIcon={(panel) => <DockTabIcon panel={panel} />}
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
              <Button
                variant="ghost"
                onClick={() => project.openToolPanel("project")}
              >
                Browse project files
              </Button>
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
