import { PencilEdit02Icon } from "@hugeicons/core-free-icons";
import { useQuery } from "@tanstack/react-query";

import { Button } from "#components/ui/button.tsx";
import { Icon } from "#components/ui/icon.tsx";
import { agentThreadsQuery } from "#lib/projects/agent.functions.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

export function ProjectThreadsPanel() {
  const workspace = useWorkspace();
  const selected = useWorkspaceState(({ agentThreadId }) => agentThreadId);
  const { data: threads = [] } = useQuery(
    agentThreadsQuery(workspace.projectId),
  );

  function open(threadId?: string) {
    workspace.selectAgentThread(threadId);
    workspace.openToolPanel("agent");
  }

  return (
    <div className="bg-background flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto overscroll-none p-2">
        <Button
          className="mb-2 w-full"
          variant="outline"
          size="xs"
          onClick={() => open()}
        >
          <Icon icon={PencilEdit02Icon} /> New chat
        </Button>
        {threads.length === 0 ? (
          <p className="text-muted-foreground p-2 text-xs">No chats</p>
        ) : (
          <div className="flex flex-col gap-1">
            {threads.map(({ id, title, mode, visibility }) => (
              <Button
                key={id}
                variant="ghost"
                type="button"
                aria-current={selected === id ? "true" : undefined}
                className="hover:bg-accent aria-current:bg-accent h-auto w-full justify-start px-2 py-1.5 text-start aria-current:font-medium sm:h-auto sm:text-xs"
                onClick={() => open(id)}
              >
                <div className="min-w-0 flex-1 truncate">
                  <div>{title}</div>
                  <div className="text-muted-foreground shrink-0 text-[0.6875rem] tabular-nums">
                    {visibility === "shared" ? `${mode} · shared` : mode}
                  </div>
                </div>
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
