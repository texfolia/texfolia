import { useParams, type RouteDefinition } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/solid/resizable";
import { createMemo, Match, Show, Switch } from "solid-js";

import { AgentThreadsProvider } from "~/features/ai/agent-threads";
import { GuestProjectView } from "~/features/projects/guest-project-view";
import { loadProject, type MemberProject } from "~/features/projects/load";
import { ProjectBottomPanel } from "~/features/projects/project-bottom-panel";
import { ProjectDock } from "~/features/projects/project-dock";
import { ProjectFooter } from "~/features/projects/project-footer";
import { ProjectHeader } from "~/features/projects/project-header";
import {
  ProjectProvider,
  useProject,
} from "~/features/projects/project-provider";
import { ProjectSidebarLeft } from "~/features/projects/project-sidebar-left";
import { ProjectSidebarRight } from "~/features/projects/project-sidebar-right";
import { ProjectThreadsPanel } from "~/features/projects/project-threads-panel";
import {
  createSettingsDialogController,
  ProjectSettingsDialog,
} from "~/features/settings/project-settings-dialog";

import workspace from "~/styles/workspace.module.css";

export const route = {
  preload: ({ params }) => {
    if (params.projectId) void loadProject(params.projectId);
  },
} satisfies RouteDefinition;

function ProjectLayout() {
  const project = useProject();
  const settings = createSettingsDialogController();

  return (
    <main
      class={[
        workspace.workspace,
        "bg-background flex h-dvh flex-col overflow-hidden",
      ]}
    >
      <ProjectSettingsDialog controller={settings} />
      <ProjectHeader settings={settings} />
      <Resizable
        class={[
          workspace.panes,
          "relative min-h-0 flex-1 rounded-none border-0",
        ]}
        data-sidebar={project.sidebar() ?? undefined}
      >
        <Show when={project.state.threadsOpen}>
          <ResizablePanel
            defaultSize={16}
            minSize={10}
            class={[
              workspace.sidebar,
              "flex min-h-0 flex-col overflow-hidden p-0",
            ]}
          >
            <ProjectThreadsPanel />
          </ResizablePanel>
          <ResizableHandle aria-label="Resize chats sidebar" />
        </Show>
        <Show when={project.state.leftOpen}>
          <ResizablePanel
            defaultSize={22}
            minSize="13rem"
            class={[
              workspace.sidebar,
              "flex min-h-0 flex-col overflow-hidden p-0",
            ]}
          >
            <ProjectSidebarLeft />
          </ResizablePanel>
          <ResizableHandle aria-label="Resize agent sidebar" />
        </Show>
        <ResizablePanel
          minSize={30}
          class={[
            workspace.main,
            "flex min-h-0 min-w-0 flex-col overflow-hidden p-0",
          ]}
        >
          <Resizable orientation="vertical" class="min-h-0 flex-1">
            <ResizablePanel
              minSize={20}
              class="flex min-h-0 flex-col overflow-hidden p-0"
            >
              <ProjectDock />
            </ResizablePanel>
            <Show when={project.state.bottomOpen}>
              <ResizableHandle aria-label="Resize bottom panel" />
              <ResizablePanel
                defaultSize={30}
                minSize={12}
                class="flex min-h-0 flex-col overflow-hidden p-0"
              >
                <ProjectBottomPanel />
              </ResizablePanel>
            </Show>
          </Resizable>
        </ResizablePanel>
        <Show when={project.state.rightPanel}>
          <ResizableHandle aria-label="Resize project sidebar" />
          <ResizablePanel
            defaultSize={22}
            minSize="14rem"
            class={[
              workspace.sidebar,
              "flex min-h-0 flex-col overflow-hidden p-0",
            ]}
          >
            <ProjectSidebarRight />
          </ResizablePanel>
        </Show>
      </Resizable>
      <ProjectFooter />
    </main>
  );
}

function MemberProjectView(props: { project: MemberProject }) {
  return (
    <ProjectProvider project={props.project}>
      <AgentThreadsProvider projectId={props.project.id}>
        <ProjectLayout />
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
