import { Link } from "@tanstack/react-router";
import { Toolbar } from "@ui-sdk/react/toolbar";
import { ArrowLeft, Play, Save } from "lucide-react";

import { LogoMark } from "#components/logo-mark.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  useShortcuts,
  type WorkspaceCommands,
} from "#lib/projects/commands.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import { ProjectCommandPalette } from "./command-palette.tsx";
import { ShareDialog } from "./dialogs.tsx";
import { MenuBar } from "./menu-bar.tsx";
import { ProjectPresenceFacepile } from "./presence.tsx";

export function ProjectHeader({ commands }: { commands: WorkspaceCommands }) {
  const workspace = useWorkspace();
  const shortcut = useShortcuts();
  const { projectName, canWrite } = useProject();
  const compiling = useWorkspaceState((state) => state.compiling);
  const canSave = useWorkspaceState(
    ({ saving, unsaved }) => !saving && unsaved.size > 0,
  );

  return (
    <header className="bg-sidebar grid h-8 shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-b px-1 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,22rem)_minmax(0,1fr)] md:max-lg:grid-cols-[auto_minmax(8rem,1fr)_auto]">
      <h1 className="sr-only">{projectName}</h1>
      <div className="flex min-w-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          className="group/home"
          aria-label="Back to projects"
          title="Back to projects"
          render={<Link to="/projects" />}
        >
          <span className="grid place-items-center *:col-start-1 *:row-start-1 *:transition-opacity *:duration-150">
            <LogoMark className="size-4 group-hover/home:opacity-0 group-focus-visible/home:opacity-0" />
            <ArrowLeft
              aria-hidden="true"
              className="size-3.5 opacity-0 group-hover/home:opacity-100 group-focus-visible/home:opacity-100 rtl:-scale-x-100"
            />
          </span>
        </Button>
        <MenuBar commands={commands} />
      </div>

      <ProjectCommandPalette commands={commands} />

      <div className="flex min-w-0 items-center justify-end gap-1.5">
        <ProjectPresenceFacepile />
        <Toolbar
          aria-label="Project actions"
          className="flex shrink-0 items-center gap-1"
        >
          <Button
            variant="ghost"
            size="icon-sm"
            className="max-sm:hidden"
            aria-label="Save"
            title={`Save (${shortcut("file.save")})`}
            disabled={!canWrite || !canSave}
            onClick={() => commands.run("file.save")}
          >
            <Save aria-hidden="true" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onPointerEnter={ShareDialog.preload}
            onFocus={ShareDialog.preload}
            onClick={() => workspace.update({ shareDialogOpen: true })}
          >
            Share
          </Button>
          <Button
            size="sm"
            aria-label="Compile"
            title={`Compile (${shortcut("file.compile")})`}
            loading={compiling}
            disabled={!canWrite}
            onClick={() => commands.run("file.compile")}
          >
            <Play aria-hidden="true" fill="currentColor" />
            Compile
          </Button>
        </Toolbar>
      </div>
    </header>
  );
}
