import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@ui-sdk/solid/resizable";
import { Show } from "solid-js";

import { ProjectBottomPanel } from "~/components/project/project-bottom-panel";
import { ProjectCommandsProvider } from "~/components/project/project-commands";
import { ProjectDock } from "~/components/project/project-dock";
import { ProjectFooter } from "~/components/project/project-footer";
import { ProjectHeader } from "~/components/project/project-header";
import { ProjectPresence } from "~/components/project/project-presence";
import { ProjectPresenceScope } from "~/components/project/project-presence-scope";
import { ProjectSidebar } from "~/components/project/project-sidebar";
import { SidebarInset, SidebarProvider } from "~/components/ui/sidebar";
import type { MemberProject } from "~/data/load-project";
import { AgentThreadsProvider } from "~/providers/agent-threads-provider";
import { ProjectProvider, useProject } from "~/providers/project-provider";

import workspace from "~/components/project/workspace.module.css";
import dock from "~/components/ui/dock.module.css";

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

export function MemberProjectView(props: { project: MemberProject }) {
  return (
    <ProjectProvider project={props.project}>
      <AgentThreadsProvider projectId={props.project.id}>
        <ProjectPresence>
          <ProjectCommandsProvider>
            <ProjectLayout />
          </ProjectCommandsProvider>
        </ProjectPresence>
      </AgentThreadsProvider>
    </ProjectProvider>
  );
}
