import { useParams, type RouteDefinition } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/solid/resizable";
import { createMemo, Match, Show, Switch } from "solid-js";

import { ProjectFooter } from "#/components/project/footer";
import { GuestWorkspace } from "#/components/project/guest-workspace";
import { ProjectHeader } from "#/components/project/header";
import { SidebarLeft } from "#/components/project/sidebar-left";
import { SidebarRight } from "#/components/project/sidebar-right";
import {
  useWorkspace,
  WorkspaceProvider,
} from "#/components/project/workspace-context";
import { WorkspaceDock } from "#/components/project/workspace-dock";
import { loadProject, type WorkspaceProject } from "#/features/projects/load";

export const route = {
  preload: ({ params }) => {
    if (params.projectId) void loadProject(params.projectId);
  },
} satisfies RouteDefinition;

function WorkspaceLayout() {
  const ws = useWorkspace();

  return (
    <main class="flex h-dvh flex-col overflow-hidden">
      <ProjectHeader />
      <Resizable class="min-h-0 flex-1">
        <Show when={ws.leftOpen()}>
          <ResizablePanel
            defaultSize={22}
            minSize={15}
            class="flex min-h-0 flex-col overflow-hidden p-0"
          >
            <SidebarLeft />
          </ResizablePanel>
          <ResizableHandle aria-label="Resize agent sidebar" />
        </Show>
        <ResizablePanel
          minSize={30}
          class="flex min-h-0 flex-col overflow-hidden p-0"
        >
          <WorkspaceDock />
        </ResizablePanel>
        <Show when={ws.rightPanel()}>
          <ResizableHandle aria-label="Resize project sidebar" />
          <ResizablePanel
            defaultSize={22}
            minSize={15}
            class="flex min-h-0 flex-col overflow-hidden p-0"
          >
            <SidebarRight />
          </ResizablePanel>
        </Show>
      </Resizable>
      <ProjectFooter />
    </main>
  );
}

function Workspace(props: { project: WorkspaceProject }) {
  return (
    <WorkspaceProvider project={props.project}>
      <WorkspaceLayout />
    </WorkspaceProvider>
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
