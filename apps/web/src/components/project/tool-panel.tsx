import { type ComponentType, Suspense } from "react";

import { lazyPart } from "#components/lazy-part.tsx";
import type { ToolPanelId } from "#lib/projects/dock-layout.ts";
import { useWorkspaceState } from "#lib/projects/workspace-context.ts";

import { ProjectFilesPanel } from "./files-panel.tsx";
import { ProjectOutlinePanel } from "./outline-panel.tsx";
import { ProjectBottomPanel } from "./problems-panel.tsx";
import { ProjectSearchPanel } from "./search-panel.tsx";
import { ProjectSymbolsPanel } from "./symbols-panel.tsx";
import { ProjectThreadsPanel } from "./threads-panel.tsx";

const AgentPanel = lazyPart(() =>
  import("./agent-panel.tsx").then((panel) => panel.AgentPanel),
);
const GitPanel = lazyPart(() =>
  import("./git-panel.tsx").then((panel) => panel.GitPanel),
);
const ReviewPanel = lazyPart(() =>
  import("./review-panel.tsx").then((panel) => panel.ReviewPanel),
);

const DiffPanel = lazyPart(() =>
  import("./diff-panel.tsx").then((panel) => panel.DiffPanel),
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

const loading = (
  <div className="bg-background flex h-full min-h-0 flex-col">
    <p className="text-muted-foreground p-2 text-xs" role="status">
      Loading…
    </p>
  </div>
);

export function ProjectToolPanel({ id }: { id: ToolPanelId }) {
  if (id === "settings") return null;
  const Panel = panels[id];
  return (
    <Suspense fallback={loading}>
      <Panel />
    </Suspense>
  );
}

export function ProjectDiffPanel({ path }: { path: string }) {
  return (
    <Suspense fallback={loading}>
      <DiffPanel path={path} />
    </Suspense>
  );
}
