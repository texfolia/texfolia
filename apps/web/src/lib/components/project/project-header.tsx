import { Link } from "@tanstack/react-router";
import { Toolbar } from "@ui-sdk/react/toolbar";
import {
  ArrowLeft,
  GitBranch,
  Play,
  Save,
  Settings,
  Share,
  Slash,
} from "lucide-react";

import { Button } from "#lib/components/ui/button.tsx";
import {
  useShortcuts,
  type WorkspaceCommands,
} from "#lib/projects/commands.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";

import { ProjectCommandPalette } from "./project-command-palette.tsx";
import { ProjectSettingsDialog, ShareDialog } from "./project-dialogs.tsx";
import { ProjectPresenceFacepile } from "./project-presence-facepile.tsx";
import { ProjectSwitcher } from "./project-switcher.tsx";

import styles from "./project-panels.module.css";

export function ProjectHeader({ commands }: { commands: WorkspaceCommands }) {
  const workspace = useWorkspace();
  const shortcut = useShortcuts();
  const { projectName, gitBranch, canWrite } = useProject();
  const compiling = useWorkspaceState((state) => state.compiling);
  const canSave = useWorkspaceState(
    ({ saving, unsaved }) => !saving && unsaved.size > 0,
  );

  return (
    <header className={styles.header}>
      <h1 className="sr-only">{projectName}</h1>
      <div className={styles.titlebar}>
        <div className={styles.headerLeft}>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Back to projects"
            title="Back to projects"
            render={<Link to="/projects" />}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>

          <nav aria-label="Project navigation" className={styles.breadcrumbNav}>
            <ProjectSwitcher />
            <div className={styles.branchWrap}>
              <Slash size={12} aria-hidden="true" className="opacity-45" />
              <Button
                variant="ghost"
                size="xs"
                title={gitBranch ?? "Open Git panel"}
                onClick={() => commands.run("panel.git")}
              >
                <GitBranch aria-hidden="true" />
                <span>{gitBranch ?? "Worktree"}</span>
              </Button>
            </div>
          </nav>

          <span className={styles.headerDivider} aria-hidden="true" />

          <Toolbar
            aria-label="Workspace toolbar"
            className={styles.headerToolbar}
          >
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Save"
              title={`Save (${shortcut("file.save")})`}
              disabled={!canWrite || !canSave}
              onClick={() => commands.run("file.save")}
            >
              <Save aria-hidden="true" />
            </Button>
            <Button
              size="xs"
              aria-label="Compile"
              title={`Compile (${shortcut("file.compile")})`}
              loading={compiling}
              disabled={!canWrite}
              onClick={() => commands.run("file.compile")}
            >
              <Play aria-hidden="true" fill="currentColor" />
              <span>Compile</span>
            </Button>
          </Toolbar>
        </div>

        <div className={styles.headerCenter}>
          <ProjectCommandPalette commands={commands} />
        </div>

        <div className={styles.headerRight}>
          <ProjectPresenceFacepile />
          <Toolbar
            aria-label="Project actions"
            className={styles.headerToolbar}
          >
            <Button
              variant="outline"
              size="xs"
              aria-label="Share"
              onPointerEnter={ShareDialog.preload}
              onFocus={ShareDialog.preload}
              onClick={() => workspace.update({ shareDialogOpen: true })}
            >
              <Share aria-hidden="true" />
              <span>Share</span>
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Settings"
              onPointerEnter={ProjectSettingsDialog.preload}
              onFocus={ProjectSettingsDialog.preload}
              title={`Settings (${shortcut("panel.settings")})`}
              onClick={() => commands.run("panel.settings")}
            >
              <Settings aria-hidden="true" />
            </Button>
          </Toolbar>
        </div>
      </div>
    </header>
  );
}
