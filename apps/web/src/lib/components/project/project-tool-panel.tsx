import { type ComponentType, Suspense } from "react";

import { lazyPart } from "#lib/components/lazy-part.tsx";
import type { ToolPanelId } from "#lib/projects/dock-layout.ts";
import { useWorkspaceState } from "#lib/projects/workspace-context.ts";

import { ProjectBottomPanel } from "./project-bottom-panel.tsx";
import { ProjectFilesPanel } from "./project-files-panel.tsx";
import { ProjectOutlinePanel } from "./project-outline-panel.tsx";
import { ProjectSearchPanel } from "./project-search-panel.tsx";
import { ProjectSymbolsPanel } from "./project-symbols-panel.tsx";
import { ProjectThreadsPanel } from "./project-threads-panel.tsx";

import styles from "./project-panels.module.css";

const AgentPanel = lazyPart(() =>
  import("./agent-panel.tsx").then((panel) => panel.AgentPanel),
);
const GitPanel = lazyPart(() =>
  import("./git-panel.tsx").then((panel) => panel.GitPanel),
);
const ReviewPanel = lazyPart(() =>
  import("./review-panel.tsx").then((panel) => panel.ReviewPanel),
);

/** Starts loading a panel that someone is about to open. */
export function preloadToolPanel(id: ToolPanelId) {
  if (id === "agent") AgentPanel.preload();
  if (id === "git") GitPanel.preload();
  if (id === "review") ReviewPanel.preload();
}

/** Settings open in a dialog instead of a panel. */
const panels: Record<Exclude<ToolPanelId, "settings">, ComponentType> = {
  project: ProjectFilesPanel,
  problems: ProjectBottomPanel,
  search: ProjectSearchPanel,
  outline: ProjectOutlinePanel,
  symbols: ProjectSymbolsPanel,
  chats: ProjectThreadsPanel,
  agent: SelectedAgentThread,
  review: ReviewPanel,
  git: GitPanel,
};

function SelectedAgentThread() {
  const threadId = useWorkspaceState(({ agentThreadId }) => agentThreadId);
  return <AgentPanel key={threadId} threadId={threadId} />;
}

export function ProjectToolPanel({ id }: { id: ToolPanelId }) {
  if (id === "settings") return null;
  const Panel = panels[id];
  return (
    <Suspense
      fallback={
        <div className={styles.panel}>
          <p className={styles.muted} role="status">
            Loading…
          </p>
        </div>
      }
    >
      <Panel />
    </Suspense>
  );
}
