import { useParams, type RouteDefinition } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { createMemo, Match, Show, Switch } from "solid-js";

import { GuestWorkspace } from "#/components/editor/guest-workspace";
import { PdfPreview } from "#/components/editor/pdf-preview";
import { WorkspaceDock } from "#/components/editor/workspace-dock";
import { WorkspaceHeader } from "#/components/editor/workspace-header";
import { WorkspaceSidebar } from "#/components/editor/workspace-sidebar";
import { loadProject, type WorkspaceProject } from "#/lib/projects/load";
import { createWorkspace } from "#/lib/workspace/create-workspace";

export const route = {
  preload: ({ params }) => {
    if (params.projectId) void loadProject(params.projectId);
  },
} satisfies RouteDefinition;

function Workspace(props: { project: WorkspaceProject }) {
  const ws = createWorkspace(props.project);

  return (
    <main class="bg-background text-foreground flex h-dvh flex-col overflow-hidden">
      <WorkspaceHeader workspace={ws} />
      <div class="flex min-h-0 flex-1 overflow-hidden">
        <WorkspaceSidebar workspace={ws} />
        <div class="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
            <Show
              when={ws.session()}
              fallback={
                <div
                  class="bg-background text-muted-foreground flex h-full min-h-0 min-w-0 flex-1 items-center justify-center text-sm"
                  aria-label="Source editor"
                >
                  Loading workspace…
                </div>
              }
            >
              {(session) => (
                <WorkspaceDock
                  project={ws.project}
                  files={ws.files()}
                  documents={session().documents}
                  preferences={session().preferences}
                  onActive={ws.setSelected}
                  onError={ws.setStatus}
                  problems={ws.problemsForPath}
                  locate={(path, line) => {
                    void ws.showInPdf(path, line);
                  }}
                  outputUrl={ws.outputUrl}
                  canComment={ws.canComment}
                  onComment={(selection) => {
                    ws.setCommentSelection(selection);
                    ws.setCommentsOpen(true);
                  }}
                  onHandle={ws.bindDock}
                />
              )}
            </Show>
          </div>
          <Show when={ws.preview.pdf()}>
            {(pdf) => (
              <div class="border-border bg-muted/20 flex min-h-0 w-[45%] min-w-[20rem] shrink-0 flex-col overflow-auto border-l p-3">
                <PdfPreview
                  pdf={pdf()}
                  target={ws.syncTexUrl() ? ws.pdfTarget() : undefined}
                  onLocate={ws.syncTexUrl() ? ws.showInSource : undefined}
                />
              </div>
            )}
          </Show>
        </div>
      </div>
    </main>
  );
}

export default function Project() {
  const params = useParams();
  const result = createMemo(() =>
    params.projectId ? loadProject(params.projectId) : undefined,
  );
  const member = () => {
    const value = result();
    return value?.kind === "member" ? value.project : undefined;
  };
  const guest = () => {
    const value = result();
    return value?.kind === "guest" ? value.project : undefined;
  };
  useHead(() => ({
    tag: "title",
    props: {
      children: `${member()?.name ?? guest()?.name ?? "Project"} | Texfolia`,
    },
  }));
  return (
    <Switch>
      <Match when={member()} keyed>
        {(project) => <Workspace project={project} />}
      </Match>
      <Match when={guest()} keyed>
        {(project) => <GuestWorkspace project={project} />}
      </Match>
      <Match when={result()?.kind === "collaborator-limit"}>
        <p class="p-6">The project has reached its sharing limit.</p>
      </Match>
      <Match when={result()?.kind === "unavailable"}>
        <p class="p-6">The project is unavailable.</p>
      </Match>
    </Switch>
  );
}
