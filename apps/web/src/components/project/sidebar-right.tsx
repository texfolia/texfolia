import { Match, Switch } from "solid-js";

import { CollaborationPanel } from "#/components/project/collaboration-panel";
import { FilesPanel } from "#/components/project/files-panel";
import { GitPanel } from "#/components/project/git-panel";
import { OutlinePanel } from "#/components/project/outline-panel";
import { useWorkspace } from "#/components/project/workspace-context";

export function SidebarRight() {
  const ws = useWorkspace();

  return (
    <aside
      id="sidebar-right"
      aria-label="Project sidebar"
      class="flex h-full min-h-0 flex-col overflow-y-auto p-3"
    >
      <Switch>
        <Match when={ws.rightPanel() === "outline"}>
          <OutlinePanel />
        </Match>
        <Match when={ws.rightPanel() === "collaboration"}>
          <CollaborationPanel
            projectId={ws.project.id}
            active={ws.rightPanel() === "collaboration"}
            selection={ws.commentSelection()}
            paths={ws.paths()}
            onClearSelection={() => ws.setCommentSelection(undefined)}
            onOpenFile={(id, anchor) => {
              ws.setCommentSelection(undefined);
              ws.revealFile(id, { kind: "comment", anchor });
            }}
          />
        </Match>
        <Match when={ws.rightPanel() === "git"}>
          <GitPanel
            projectId={ws.project.id}
            canWrite={ws.canWrite()}
            assistantAvailable={ws.project.assistantAvailable}
            onChanged={ws.refreshFiles}
            beforeChange={ws.saveSources}
          />
        </Match>
        <Match when={ws.rightPanel() === "files"}>
          <FilesPanel />
        </Match>
      </Switch>
    </aside>
  );
}
