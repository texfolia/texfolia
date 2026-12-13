import { Show } from "solid-js";

import { AgentPanel } from "#/features/ai/agent-panel";
import { useProject } from "#/features/projects/project-provider";

export function ProjectSidebarLeft() {
  const project = useProject();

  return (
    <aside
      id="sidebar-left"
      aria-label="Agent"
      class="flex h-full min-h-0 flex-col overflow-hidden"
    >
      <Show
        when={project.assistantAvailable}
        fallback={<p class="p-3">Agent is unavailable for this project.</p>}
      >
        <AgentPanel
          projectId={project.id}
          userId={project.userId}
          canWrite={project.state.canWrite}
          beforeSend={project.saveSources}
        />
      </Show>
    </aside>
  );
}
