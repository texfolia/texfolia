import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/solid/toolbar";

import { CommandPalette } from "#/features/projects/command-palette";
import { useProject } from "#/features/projects/project-provider";
import {
  ProjectSettingsTrigger,
  type SettingsDialogController,
} from "#/features/settings/project-settings-dialog";
import { ShareDialog } from "#/features/sharing/share-dialog";

export function ProjectHeader(props: { settings: SettingsDialogController }) {
  const project = useProject();

  return (
    <header class="border-border flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5">
      <div class="flex min-w-0 items-center gap-3">
        <a href="/projects">Projects</a>
        <h1 class="truncate">{project.name}</h1>
      </div>
      <Toolbar aria-label="Project actions">
        <CommandPalette />
        <ToolbarSeparator />
        <ToolbarButton
          disabled={
            !project.state.canWrite ||
            project.state.saving ||
            project.state.building
          }
          onClick={() => void project.save()}
        >
          Save
        </ToolbarButton>
        <ShareDialog projectId={project.id} />
        <ProjectSettingsTrigger controller={props.settings} />
        <ToolbarSeparator />
        <ToolbarButton
          data-variant="solid"
          disabled={
            !project.state.canWrite ||
            !project.mainFile() ||
            project.state.saving ||
            project.state.building
          }
          onClick={() => void project.compile()}
        >
          Compile
        </ToolbarButton>
      </Toolbar>
    </header>
  );
}
