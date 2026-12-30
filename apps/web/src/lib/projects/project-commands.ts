import { compileProject, saveProject } from "./build.ts";
import {
  commandHotkeys,
  createWorkspaceCommands,
  type EditorActionId,
  editorActionLabels,
  type WorkspaceCommand,
} from "./commands.ts";
import { toolPanelIds, toolPanels } from "./dock-layout.ts";
import { isSidebarTool } from "./sidebar-layout.ts";
import { pdfPathOf, type ProjectWorkspaceState } from "./workspace-state.ts";

const isEditorAction = (id: string): id is EditorActionId =>
  Object.hasOwn(editorActionLabels, id);

const splits = [
  ["view.splitRight", "Split right", "right"],
  ["view.splitLeft", "Split left", "left"],
  ["view.splitUp", "Split up", "top"],
  ["view.splitDown", "Split down", "bottom"],
] as const;

function download(url: string, name = "") {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
}

export function projectCommands(workspace: ProjectWorkspaceState) {
  const commands: WorkspaceCommand[] = [
    {
      id: "palette.open",
      label: "Command palette",
      group: "view",
      scope: "workspace",
      inPalette: false,
      run: () => {
        const { palette } = workspace.state;
        workspace.update({ palette: palette === "all" ? null : "all" });
      },
    },
    {
      id: "file.new",
      label: "New file",
      group: "file",
      scope: "workspace",
      enabled: () => workspace.project.canWrite,
      run: () => workspace.update({ createEntryRequest: { kind: "text" } }),
    },
    {
      id: "file.newFolder",
      label: "New folder",
      group: "file",
      scope: "workspace",
      enabled: () => workspace.project.canWrite,
      run: () => workspace.update({ createEntryRequest: { kind: "folder" } }),
    },
    {
      id: "file.open",
      label: "Open file",
      group: "file",
      scope: "workspace",
      run: () => {
        const { palette } = workspace.state;
        workspace.update({ palette: palette === "files" ? null : "files" });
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
      id: "file.downloadPdf",
      label: "Download PDF",
      group: "file",
      scope: "workspace",
      enabled: () => Boolean(workspace.project.builds.preview?.pdfUrl),
      run: () =>
        download(
          workspace.project.builds.preview?.pdfUrl ?? "",
          pdfPathOf(workspace.project).split("/").at(-1),
        ),
    },
    {
      id: "file.download",
      label: "Download ZIP",
      group: "file",
      scope: "workspace",
      run: () => download(`/api/export/${workspace.projectId}`),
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
    ...splits.map(([id, label, direction]): WorkspaceCommand => ({
      id,
      label,
      group: "view",
      scope: "workspace",
      enabled: () =>
        !workspace.state.compact &&
        workspace.state.layout.activePanelId !== null,
      run: () => workspace.splitPane(direction),
    })),
    ...toolPanelIds
      .filter(isSidebarTool)
      .filter((id) => id !== "search")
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
