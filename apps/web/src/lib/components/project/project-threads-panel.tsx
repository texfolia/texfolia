import { useQuery } from "@tanstack/react-query";
import { SquarePen } from "lucide-react";

import { Button } from "#lib/components/ui/button.tsx";
import { agentThreadsQuery } from "#lib/projects/agent.functions.ts";
import {
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import styles from "./project-panels.module.css";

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
    <div className={styles.panel}>
      <div className={styles.panelScroll}>
        <Button
          className="mb-2 w-full"
          variant="outline"
          size="sm"
          onClick={() => open()}
        >
          <SquarePen aria-hidden="true" /> New chat
        </Button>
        {threads.length === 0 ? (
          <p className={styles.muted}>No chats yet.</p>
        ) : (
          <div className={styles.stackTight}>
            {threads.map(({ id, title, mode, visibility }) => (
              <Button
                key={id}
                variant="ghost"
                type="button"
                aria-current={selected === id ? "true" : undefined}
                className={`${styles.rowButton} aria-current:bg-accent h-auto justify-start aria-current:font-medium`}
                onClick={() => open(id)}
              >
                <div className={styles.truncate}>
                  <div>{title}</div>
                  <div className={styles.tabular}>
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
