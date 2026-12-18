import { useParams, type RouteDefinition } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/solid/resizable";
import { createMemo, Match, Show, Switch } from "solid-js";

import { GuestProjectView } from "~/components/project/guest-project-view";
import { ProjectBottomPanel } from "~/components/project/project-bottom-panel";
import { ProjectDock } from "~/components/project/project-dock";
import { ProjectFooter } from "~/components/project/project-footer";
import { ProjectHeader } from "~/components/project/project-header";
import { ProjectPresence } from "~/components/project/project-presence";
import { ProjectPresenceScope } from "~/components/project/project-presence-scope";
import { ProjectSidebar } from "~/components/project/project-sidebar";
import { SidebarInset, SidebarProvider } from "~/components/ui/sidebar";
import { loadProject, type MemberProject } from "~/data/projects/load";
import { AgentThreadsProvider } from "~/providers/agent-threads-provider";
import { ProjectProvider, useProject } from "~/providers/project-provider";

import workspace from "~/components/project/workspace.module.css";
import dock from "~/components/ui/dock.module.css";

export const route = {
  preload: ({ params }) => {
    if (params.projectId) void loadProject(params.projectId);
  },
} satisfies RouteDefinition;

function ProjectLayout() {
  const project = useProject();

  return (
    <SidebarProvider label="Project">
      <ProjectSidebar />
      <SidebarInset class={workspace.workspace}>
        <ProjectHeader />
        <Resizable
          aria-label="Workspace and bottom panel"
          orientation="vertical"
          class="min-h-0 flex-1 rounded-none border-0"
        >
          <ResizablePanel
            minSize={20}
            class="flex min-h-0 flex-col overflow-hidden p-0"
          >
            <ProjectPresenceScope>
              <ProjectDock />
            </ProjectPresenceScope>
          </ResizablePanel>
          <Show when={project.state.bottomOpen}>
            <ResizableHandle
              aria-label="Resize bottom panel"
              class={dock.splitHandle}
            />
            <ResizablePanel
              defaultSize={30}
              minSize={12}
              class="flex min-h-0 flex-col overflow-hidden p-0"
            >
              <ProjectBottomPanel />
            </ResizablePanel>
          </Show>
        </Resizable>
        <ProjectFooter />
      </SidebarInset>
    </SidebarProvider>
  );
}

function MemberProjectView(props: { project: MemberProject }) {
  return (
    <ProjectProvider project={props.project}>
      <AgentThreadsProvider projectId={props.project.id}>
        <ProjectPresence>
          <ProjectLayout />
        </ProjectPresence>
      </AgentThreadsProvider>
    </ProjectProvider>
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
        {(project) => <MemberProjectView project={project} />}
      </Match>
      <Match when={guest()} keyed>
        {(project) => <GuestProjectView project={project} />}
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
