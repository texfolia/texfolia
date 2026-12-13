import { Show } from "solid-js";

import { AgentPanel } from "#/components/project/agent-panel";
import { useWorkspace } from "#/components/project/workspace-context";

export function SidebarLeft() {
  const ws = useWorkspace();

  return (
    <aside
      id="sidebar-left"
      aria-label="Agent"
      class="flex h-full min-h-0 flex-col overflow-hidden"
    >
      <Show
        when={ws.project.assistantAvailable}
        fallback={<p class="p-3">Agent is unavailable for this project.</p>}
      >
        <AgentPanel
          projectId={ws.project.id}
          userId={ws.project.userId}
          canWrite={ws.canWrite()}
          beforeSend={ws.saveSources}
        />
      </Show>
    </aside>
  );
}
