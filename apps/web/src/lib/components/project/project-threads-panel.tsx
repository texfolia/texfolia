import { useQuery } from "@tanstack/react-query";
import { SquarePen } from "lucide-react";

import { Button } from "#lib/components/ui/button.tsx";
import * as Tooltip from "#lib/components/ui/tooltip.tsx";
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
      <div className={styles.panelHeader}>
        <span className={styles.panelTitle}>Chats</span>
        <Tooltip.Root>
          <Tooltip.Trigger
            aria-label="New chat"
            onClick={() => open()}
            render={<Button variant="ghost" size="icon-xs" />}
          >
            <SquarePen aria-hidden="true" />
          </Tooltip.Trigger>
          <Tooltip.Content side="bottom">New chat</Tooltip.Content>
        </Tooltip.Root>
      </div>

      <div className={styles.panelScroll}>
        {threads.length === 0 ? (
          <p className={styles.muted}>No chats yet.</p>
        ) : (
          <div className={styles.stackTight}>
            {threads.map(({ id, title, mode, visibility }) => (
              <button
                key={id}
                type="button"
                aria-current={selected === id ? "true" : undefined}
                className={`${styles.rowButton} aria-current:bg-accent aria-current:font-medium`}
                onClick={() => open(id)}
              >
                <div className={styles.truncate}>
                  <div>{title}</div>
                  <div className={styles.tabular}>
                    {visibility === "shared" ? `${mode} · shared` : mode}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
