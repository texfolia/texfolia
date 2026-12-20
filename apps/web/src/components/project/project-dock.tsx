import { FileText } from "@lucide/solid";
import {
  createMemo,
  createSignal,
  For,
  lazy,
  Loading,
  Match,
  onSettled,
  Show,
  Switch,
  untrack,
} from "solid-js";

import { SettingsWorkspace } from "~/components/settings/settings-workspace";
import { Button } from "~/components/ui/button";
import { Dock } from "~/components/ui/dock";
import { MenuItem, MenuSeparator } from "~/components/ui/dropdown-menu";
import { Skeleton, SkeletonLines } from "~/components/ui/skeleton";
import type { CollaborativeDocuments } from "~/lib/collaboration/documents";
import { fileProfile } from "~/lib/editor/file-profile";
import { visualModeFor } from "~/lib/editor/rich-text/visual-mode";
import type {
  EditorAnnotations,
  SourceSelectionRange,
} from "~/lib/editor/source-annotations";
import {
  isToolPanelId,
  type ToolPanelId,
  toolPanelIds,
  toolPanels,
} from "~/lib/projects/dock-layout";
import { createAnchor } from "~/lib/review/anchor";
import { resolveReviewAnnotations } from "~/lib/review/annotations";
import type { AccountSettingsStore } from "~/lib/settings/settings.functions";
import type { DockPanel } from "~/primitives/dock/index";
import { useProject } from "~/providers/project-provider";

import { Editor } from "../editor/editor";
import { AgentPanel } from "./agent-panel";
import { GitPanel } from "./git-panel";
import { PdfSkeleton } from "./pdf-skeleton";
import { useProjectCommands } from "./project-commands";
import {
  type DockEntryRequest,
  ProjectDockCreateEntry,
} from "./project-dock-create-entry";
import { ProjectDockSkeleton } from "./project-dock-skeleton";
import { ProjectFilesPanel } from "./project-files-panel";
import { ProjectOutlinePanel } from "./project-outline-panel";
import { ProjectSearchPanel } from "./project-search-panel";
import { ProjectSymbolsPanel } from "./project-symbols-panel";
import { ProjectThreadsPanel } from "./project-threads-panel";
import { ReviewPanel } from "./review-panel";
import { toolIcons } from "./tool-icons";

const FilePreview = lazy(() =>
  import("./file-preview").then(({ FilePreview }) => ({
    default: FilePreview,
  })),
);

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

function ToolView(props: { id: ToolPanelId }) {
  const project = useProject();
  return (
    <section
      class="flex h-full min-h-0 flex-col"
      aria-label={toolPanels[props.id].title}
      onFocusIn={() => project.setFileSelection([])}
    >
      <Switch>
        <Match when={props.id === "chats"}>
          <ProjectThreadsPanel />
        </Match>
        <Match when={props.id === "agent"}>
          <AgentPanel
            projectId={project.id}
            userId={project.userId}
            canReview={project.state.canReview}
            canWrite={project.state.canWrite}
            beforeSend={project.saveSources}
          />
        </Match>
        <Match when={props.id === "search"}>
          <div class="h-full min-h-0 overflow-y-auto p-4">
            <ProjectSearchPanel
              sources={project.searchSources}
              reveal={project.revealSource}
            />
          </div>
        </Match>
        <Match when={props.id === "outline"}>
          <div class="flex h-full min-h-0 flex-col overflow-y-auto p-3">
            <ProjectOutlinePanel />
          </div>
        </Match>
        <Match when={props.id === "symbols"}>
          <ProjectSymbolsPanel />
        </Match>
        <Match when={props.id === "git"}>
          <div class="flex h-full min-h-0 flex-col overflow-y-auto p-3">
            <GitPanel
              projectId={project.id}
              canWrite={project.state.canWrite}
              onChanged={project.refreshFiles}
              beforeChange={project.saveSources}
            />
          </div>
        </Match>
        <Match when={props.id === "review"}>
          <div class="flex h-full min-h-0 flex-col overflow-y-auto p-3">
            <ReviewPanel />
          </div>
        </Match>
        <Match when={props.id === "project"}>
          <ProjectFilesPanel />
        </Match>
        <Match when={props.id === "settings"}>
          <SettingsWorkspace project={project} />
        </Match>
      </Switch>
    </section>
  );
}
function DocumentView(props: {
  panel: DockPanel;
  documents: CollaborativeDocuments;
  preferences: AccountSettingsStore;
}) {
  const project = useProject();
  const commands = useProjectCommands();
  const panel = props.panel;
  const generated = panel.component === "generated";
  const preview = panel.component === "preview";
  const id = preview ? panel.id.slice("preview:".length) : panel.id;
  const file = () => project.filesById().get(id);
  const path = () =>
    generated ? panel.id.slice("out:".length) : (file()?.path ?? panel.title);
  const compiled = () => generated && path() === project.preview.path();
  const binary = untrack(() => file()?.kind === "binary");
  const editableSource = !generated && !binary;
  if (editableSource) onSettled(() => props.documents.hold(id));
  const document = () =>
    editableSource ? project.openDocuments().get(id) : undefined;
  const url = () =>
    generated
      ? project.outputUrl(path())
      : binary
        ? `/api/sources/${project.id}/${id}`
        : undefined;
  const fileThreads = createMemo(() =>
    editableSource
      ? project
          .reviewThreads()
          .filter((t) => t.nodeId === id && t.status === "open")
      : [],
  );
  const annotations: EditorAnnotations | undefined = editableSource
    ? {
        resolve: (source) =>
          resolveReviewAnnotations(
            source,
            fileThreads(),
            project.selectedReviewThreadId(),
          ),
        version: () => ({
          threads: fileThreads(),
          selectedId: project.selectedReviewThreadId(),
        }),
        onSelect: (threadId) => project.selectReviewThread(threadId),
      }
    : undefined;

  function startReview(
    kind: "comment" | "suggestion",
    selection?: SourceSelectionRange,
  ) {
    if (!project.state.canReview) return;
    project.startReviewDraft({
      nodeId: id,
      path: path(),
      kind,
      anchor: selection
        ? createAnchor(selection.source, selection.from, selection.to)
        : undefined,
    });
  }

  return (
    <section
      class="flex h-full min-h-0 flex-col"
      aria-label={`File ${path()}`}
      onFocusIn={() =>
        project.setFileSelection(file() || generated ? [id] : [])
      }
    >
      <Show
        when={!editableSource || document()}
        fallback={
          <div class="min-h-0 flex-1 overflow-hidden">
            <Show when={visualModeFor(path())}>
              <div class="flex h-[41px] items-center justify-end px-2 sm:h-[38px]">
                <Skeleton class="h-7 w-32" />
              </div>
            </Show>
            <SkeletonLines />
          </div>
        }
      >
        <Show
          when={!preview && document()}
          fallback={
            <Loading
              fallback={
                path().toLowerCase().endsWith(".pdf") ? (
                  <div class="min-h-0 flex-1 overflow-hidden bg-(--pdf-surround) p-3">
                    <PdfSkeleton />
                  </div>
                ) : (
                  <SkeletonLines />
                )
              }
            >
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
                  onLocate={(line) => void project.showInPdf(currentPath, line)}
                  onActivate={project.setActiveEditor}
                  path={currentPath}
                  profile={fileProfile(currentPath)}
                  completion={project.completion()}
                  publishSyntax={(items) =>
                    project.publishSyntax(currentPath, items)
                  }
                  onError={project.setStatus}
                  reveal={
                    project.state.reveal?.id === props.panel.id
                      ? project.state.reveal?.target
                      : undefined
                  }
                  annotations={annotations}
                  registerActions={(actions) =>
                    commands.registerEditor(panel.id, actions)
                  }
                  onReview={project.state.canReview ? startReview : undefined}
                />
              )}
            </Show>
          )}
        </Show>
      </Show>
    </section>
  );
}

export function ProjectDock() {
  const project = useProject();
  const [createEntry, setCreateEntry] = createSignal<DockEntryRequest>();

  return (
    <>
      <Show when={project.session()} fallback={<ProjectDockSkeleton />}>
        {(session) => (
          <Dock
            aria-label="Workspace dock"
            class="h-full min-h-0 min-w-0 flex-1"
            layout={project.layout()}
            stacked={project.compact()}
            onLayoutChange={project.setLayout}
            renderTabIcon={(panel) => <DockTabIcon panel={panel} />}
            renderNewMenu={(groupId) => (
              <>
                <Show when={project.state.canWrite}>
                  <MenuItem
                    value="new-file"
                    onSelect={() => setCreateEntry({ kind: "text", groupId })}
                  >
                    New file…
                  </MenuItem>
                  <MenuItem
                    value="new-folder"
                    onSelect={() => setCreateEntry({ kind: "folder", groupId })}
                  >
                    New folder…
                  </MenuItem>
                  <MenuSeparator />
                </Show>
                <For each={toolPanelIds}>
                  {(id) => (
                    <MenuItem
                      value={id}
                      onSelect={() => project.openToolPanel(id, groupId)}
                    >
                      {toolPanels[id].title}
                    </MenuItem>
                  )}
                </For>
              </>
            )}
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
            renderPanel={(panel) =>
              isToolPanelId(panel.component) ? (
                <ToolView id={panel.component} />
              ) : (
                <DocumentView
                  panel={panel}
                  documents={session().documents}
                  preferences={session().preferences}
                />
              )
            }
          />
        )}
      </Show>
      <ProjectDockCreateEntry
        request={createEntry()}
        onClose={() => setCreateEntry(undefined)}
      />
    </>
  );
}
