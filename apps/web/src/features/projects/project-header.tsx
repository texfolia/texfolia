import { ArrowLeft, Play, Save } from "@lucide/solid";
import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/solid/toolbar";
import { Show } from "solid-js";

import { LogoMark } from "#/components/logo";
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
    <header class="border-border flex h-13 shrink-0 items-center justify-between gap-2 border-b px-2 sm:px-4">
      <div class="flex min-w-0 items-center gap-1 sm:gap-3">
        <Show
          when={project.sidebar()}
          fallback={
            <a
              href="/projects"
              aria-label="Projects"
              title="Projects"
              class="grid size-8 shrink-0 place-items-center rounded-md"
            >
              <LogoMark class="size-[23px]" />
            </a>
          }
        >
          <button
            type="button"
            aria-label="Back to editor"
            title="Back to editor"
            class="grid size-8 shrink-0 place-items-center rounded-md"
            onClick={project.closeSidebar}
          >
            <ArrowLeft aria-hidden="true" class="size-5" strokeWidth={1.6} />
          </button>
        </Show>
        <h1
          class="truncate text-sm font-medium tracking-tight"
          title={project.name}
        >
          {project.name}
        </h1>
      </div>
      <Toolbar aria-label="Project actions" class="project-actions">
        <CommandPalette />
        <ToolbarSeparator class="hidden sm:block" />
        <ToolbarButton
          aria-label="Save"
          title="Save"
          disabled={
            !project.state.canWrite ||
            project.state.saving ||
            project.state.building
          }
          onClick={() => void project.save()}
        >
          <Save aria-hidden="true" />
        </ToolbarButton>
        <ShareDialog projectId={project.id} />
        <ProjectSettingsTrigger controller={props.settings} />
        <ToolbarButton
          aria-label="Compile"
          title="Compile"
          data-variant="solid"
          disabled={
            !project.state.canWrite ||
            !project.mainFile() ||
            project.state.saving ||
            project.state.building
          }
          onClick={() => void project.compile()}
        >
          <Play aria-hidden="true" fill="currentColor" />
          <span class="hidden min-[370px]:inline">Compile</span>
        </ToolbarButton>
      </Toolbar>
    </header>
  );
}
