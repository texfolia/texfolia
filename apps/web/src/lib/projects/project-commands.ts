import { compileProject, saveProject } from "./build.ts";
import {
  commandHotkeys,
  createWorkspaceCommands,
  type EditorActionId,
  editorActionLabels,
  type WorkspaceCommand,
} from "./commands.ts";
import { toolPanelIds, toolPanels } from "./dock-layout.ts";
import type { ProjectWorkspaceState } from "./workspace-state.ts";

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
        const { commandPaletteOpen } = workspace.state;
        workspace.update({ commandPaletteOpen: !commandPaletteOpen });
      },
    },
    {
      id: "file.save",
      label: "Save",
      group: "file",
      scope: "workspace",
      enabled: () => workspace.project.canWrite,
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
      enabled: () => workspace.project.canWrite,
      run: () => compileProject(workspace),
    },
    {
      id: "file.download",
      label: "Download ZIP",
      group: "file",
      scope: "workspace",
      run: () => {
        const link = document.createElement("a");
        link.href = `/api/export/${workspace.projectId}`;
        link.download = "";
        link.click();
      },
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
      .filter((id) => id !== "search" && id !== "settings" && id !== "problems")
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
        workspace.update({ settingsDialogOpen: true });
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
    commands.map((command) => ({
      ...command,
      hotkey: commandHotkeys[command.id],
    })),
  );
}
