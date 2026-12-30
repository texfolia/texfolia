import {
  ArrowLeft02Icon,
  Download01Icon,
  PlayIcon,
} from "@hugeicons/core-free-icons";
import { Link } from "@tanstack/react-router";
import { Toolbar } from "@ui-sdk/react/toolbar";

import { LogoMark } from "#components/logo-mark.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "#components/ui/dropdown-menu.tsx";
import { Icon } from "#components/ui/icon.tsx";
import {
  useShortcuts,
  type WorkspaceCommands,
} from "#lib/projects/commands.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import { CommandItems } from "./command-items.tsx";
import { ProjectCommandPalette } from "./command-palette.tsx";
import { ShareDialog } from "./dialogs.tsx";
import { MenuBar } from "./menu-bar.tsx";
import { ProjectPresenceFacepile } from "./presence.tsx";

export function ProjectHeader({ commands }: { commands: WorkspaceCommands }) {
  const workspace = useWorkspace();
  const shortcut = useShortcuts();
  const { projectName, canWrite } = useProject();
  const compiling = useWorkspaceState((state) => state.compiling);

  return (
    <header className="bg-sidebar grid h-10 shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 border-b px-2 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,22rem)_minmax(0,1fr)] md:max-lg:grid-cols-[auto_minmax(8rem,1fr)_auto]">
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
            <Icon
              icon={ArrowLeft02Icon}
              className="size-3.5 opacity-0 group-hover/home:opacity-100 group-focus-visible/home:opacity-100 rtl:-scale-x-100"
            />
          </span>
        </Button>
        <MenuBar commands={commands} />
      </div>

      <ProjectCommandPalette commands={commands} />

      <div className="flex min-w-0 items-center justify-end gap-2">
        <ProjectPresenceFacepile />
        <Toolbar
          aria-label="Project actions"
          className="flex shrink-0 items-center gap-1.5"
        >
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="max-sm:hidden"
                  aria-label="Export"
                  title="Export"
                />
              }
            >
              <Icon icon={Download01Icon} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-auto min-w-40">
              <CommandItems
                commands={commands}
                items={[
                  { label: "Download PDF", command: "file.downloadPdf" },
                  { label: "Download ZIP", command: "file.download" },
                ]}
              />
            </DropdownMenuContent>
          </DropdownMenu>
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
            <Icon icon={PlayIcon} fill="currentColor" />
            Compile
          </Button>
        </Toolbar>
      </div>
    </header>
  );
}
