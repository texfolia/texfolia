import type { Hotkey } from "@tanstack/svelte-hotkeys";

import { compileProject, saveProject } from "./build.ts";
import {
  COMMAND_HOTKEYS,
  createWorkspaceCommands,
  type EditorActionId,
  editorActionLabels,
  type WorkspaceCommand,
  type WorkspaceCommandId,
} from "./commands.ts";
import { toolPanelIds, toolPanels } from "./dock-layout.ts";
import type { ProjectWorkspaceState } from "./workspace-state.svelte.ts";

const hotkeys: Partial<Record<WorkspaceCommandId, Hotkey>> = COMMAND_HOTKEYS;
const isEditorAction = (id: string): id is EditorActionId =>
  Object.hasOwn(editorActionLabels, id);

export function projectCommands(workspace: ProjectWorkspaceState) {
  const commands: WorkspaceCommand[] = [
    {
      id: "palette.open",
      label: "Command palette",
      group: "view",
      scope: "workspace",
      inPalette: false,
      run: () => {
        workspace.commandPaletteOpen = !workspace.commandPaletteOpen;
      },
    },
    {
      id: "file.save",
      label: "Save",
      group: "file",
      scope: "workspace",
      enabled: () => workspace.canWrite,
      run: async () => {
        if (workspace.settings.compile.onSave) await compileProject(workspace);
        else await saveProject(workspace);
      },
    },
    {
      id: "file.compile",
      label: "Compile",
      group: "file",
      scope: "workspace",
      enabled: () => workspace.canWrite,
      run: () => compileProject(workspace),
    },
    {
      id: "panel.search",
      label: "Search in project",
      group: "file",
      scope: "workspace",
      run: () => workspace.openToolPanel("search"),
    },
    ...Object.keys(editorActionLabels)
      .filter(isEditorAction)
      .map((action): WorkspaceCommand => ({
        id: `editor.${action}`,
        label: editorActionLabels[action],
        group: "editor",
        scope: "editor",
        enabled: () => Boolean(workspace.editorActions?.[action]),
        run: () => workspace.editorActions?.[action]?.run(),
      })),
    ...toolPanelIds
      .filter((id) => id !== "search" && id !== "settings")
      .map((id): WorkspaceCommand => ({
        id: `panel.${id}`,
        label: `Show ${toolPanels[id].title} panel`,
        group: "view",
        scope: "workspace",
        run: () => workspace.openToolPanel(id),
      })),
    {
      id: "panel.settings",
      label: "Open Settings",
      group: "view",
      scope: "workspace",
      run: () => {
        workspace.settingsDialogOpen = true;
      },
    },
    {
      id: "view.toggleBottom",
      label: "Toggle bottom panel",
      group: "view",
      scope: "workspace",
      run: () => workspace.toggleBottomPanel(),
    },
    {
      id: "panel.problems",
      label: "Show Problems",
      group: "view",
      scope: "workspace",
      run: () => workspace.openBottomPanel("problems"),
    },
    {
      id: "panel.output",
      label: "Show Output",
      group: "view",
      scope: "workspace",
      run: () => workspace.openBottomPanel("output"),
    },
  ];
  return createWorkspaceCommands(
    commands.map((command) => ({ ...command, hotkey: hotkeys[command.id] })),
  );
}
