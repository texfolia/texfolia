import { Match, Switch } from "solid-js";

import { OutlinePanel } from "~/components/editor/outline-panel";
import { GitPanel } from "~/components/git/git-panel";
import { ProjectFilesPanel } from "~/components/projects/project-files-panel";
import { useProject } from "~/providers/project-provider";

import workspace from "~/styles/workspace.module.css";

const titles = { outline: "Outline", git: "Git", project: "Project" } as const;

export function ProjectSidebarRight() {
  const project = useProject();

  return (
    <aside
      id="sidebar-right"
      aria-label="Project sidebar"
      class="flex h-full min-h-0 flex-col"
      data-panel={project.state.rightPanel ?? undefined}
    >
      <h2 class={workspace.panelHeader}>
        {titles[project.state.rightPanel ?? "project"]}
      </h2>
      <div class="flex min-h-0 flex-1 flex-col overflow-y-auto p-3 in-data-[panel=project]:p-0">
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
      </div>
    </aside>
  );
}
