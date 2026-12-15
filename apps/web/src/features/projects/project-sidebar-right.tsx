import { Match, Switch } from "solid-js";

import { OutlinePanel } from "~/features/editor/outline-panel";
import { GitPanel } from "~/features/git/git-panel";
import { ProjectFilesPanel } from "~/features/projects/project-files-panel";
import { useProject } from "~/features/projects/project-provider";

export function ProjectSidebarRight() {
  const project = useProject();

  return (
    <aside
      id="sidebar-right"
      aria-label="Project sidebar"
      class="flex h-full min-h-0 flex-col overflow-y-auto p-3 data-[panel=project]:p-0"
      data-panel={project.state.rightPanel ?? undefined}
    >
      <Switch>
        <Match when={project.state.rightPanel === "outline"}>
          <OutlinePanel />
        </Match>
        <Match when={project.state.rightPanel === "git"}>
          <GitPanel
            projectId={project.id}
            canWrite={project.state.canWrite}
            onChanged={project.refreshFiles}
            beforeChange={project.saveSources}
          />
        </Match>
        <Match when={project.state.rightPanel === "project"}>
          <ProjectFilesPanel />
        </Match>
      </Switch>
    </aside>
  );
}
