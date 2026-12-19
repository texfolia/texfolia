import { createHotkeys } from "@tanstack/solid-hotkeys";
import {
  createContext,
  createSignal,
  useContext,
  type ParentProps,
} from "solid-js";

import type { EditorActions } from "~/components/editor/editor-actions";
import { toolPanelIds, type ToolPanelId } from "~/lib/projects/dock-layout";
import {
  editorShortcuts,
  projectShortcuts,
  toolShortcuts,
  type EditorActionId,
} from "~/lib/projects/shortcuts";
import { useProject } from "~/providers/project-provider";

export const toggleToolCommands = new Set<ToolPanelId>(["chats", "agent"]);

function useProjectCommandState() {
  const project = useProject();
  const [paletteOpen, setPaletteOpen] = createSignal(false);
  const [editors, setEditors] = createSignal(new Map<string, EditorActions>());
  const canSave = () =>
    project.state.canWrite && !project.state.saving && !project.state.building;
  const canCompile = () => canSave() && Boolean(project.mainFile());

  function registerEditor(panelId: string, actions: EditorActions) {
    setEditors((previous) => new Map(previous).set(panelId, actions));
    return () =>
      setEditors((previous) => {
        if (previous.get(panelId) !== actions) return previous;
        const next = new Map(previous);
        next.delete(panelId);
        return next;
      });
  }

  function editorAction(id: EditorActionId) {
    const panel = project.activePanelId();
    return panel ? editors().get(panel)?.[id] : undefined;
  }

  function editorActionEnabled(id: EditorActionId) {
    const action = editorAction(id);
    return Boolean(action && (action.enabled?.() ?? true));
  }

  function runEditorAction(id: EditorActionId) {
    if (editorActionEnabled(id)) editorAction(id)?.run();
  }

  createHotkeys(
    () => [
      {
        hotkey: projectShortcuts.palette,
        callback: () => setPaletteOpen(!paletteOpen()),
      },
      {
        hotkey: projectShortcuts.save,
        callback: () => void project.save(),
        options: { enabled: canSave() && !paletteOpen() },
      },
      {
        hotkey: projectShortcuts.compile,
        callback: () => void project.compile(),
        options: { enabled: canCompile() && !paletteOpen() },
      },
      ...toolPanelIds.map((id) => ({
        hotkey: toolShortcuts[id],
        callback: () => project.toggleToolPanel(id),
        options: { enabled: !paletteOpen() },
      })),
      {
        hotkey: projectShortcuts.bottom,
        callback: () => project.toggleBottomPanel(),
        options: { enabled: !paletteOpen() },
      },
      {
        hotkey: projectShortcuts.problems,
        callback: () => project.toggleBottomPanel("problems"),
        options: { enabled: !paletteOpen() },
      },
      ...(Object.keys(editorShortcuts) as EditorActionId[]).map((id) => ({
        hotkey: editorShortcuts[id],
        callback: () => runEditorAction(id),
        options: { enabled: !paletteOpen() && editorActionEnabled(id) },
      })),
    ],
    { ignoreInputs: false, requireReset: true },
  );

  return {
    paletteOpen,
    setPaletteOpen,
    registerEditor,
    editorAction,
    editorActionEnabled,
    runEditorAction,
    canSave,
    canCompile,
  };
}

const ProjectCommandsContext =
  createContext<ReturnType<typeof useProjectCommandState>>();

export function ProjectCommandsProvider(props: ParentProps) {
  const commands = useProjectCommandState();
  return (
    <ProjectCommandsContext value={commands}>
      {props.children}
    </ProjectCommandsContext>
  );
}

export function useProjectCommands() {
  const commands = useContext(ProjectCommandsContext);
  if (!commands) throw new Error("ProjectCommandsProvider is missing.");
  return commands;
}
