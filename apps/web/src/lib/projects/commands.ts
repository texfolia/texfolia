import { type Hotkey, useFormatForDisplay } from "@tanstack/react-hotkeys";

import type { ToolPanelId } from "./dock-layout.ts";

export const editorActionLabels = {
  undo: "Undo",
  redo: "Redo",
  find: "Find in file",
  format: "Format document",
  locate: "Show in PDF",
  comment: "Add review comment",
  suggest: "Propose text suggestion",
  ask: "Ask agent about selection",
  bold: "Bold",
  italic: "Italic",
  code: "Code",
  paragraph: "Paragraph",
  section: "Section",
  subsection: "Subsection",
  bullets: "Bulleted list",
  numbering: "Numbered list",
  figure: "Insert figure",
  table: "Insert table",
  cite: "Insert citation",
};
export type EditorActionId = keyof typeof editorActionLabels;

/** What an open editor can do to its file. */
export type EditorActions = Partial<
  Record<EditorActionId, { run: () => void }>
> & { insertText?: (text: string) => void };

/** Undo and redo in the file's shared history, which both editors use. */
export const undoActions = (
  manager: { undo: () => unknown; redo: () => unknown },
  focus: () => void,
) => ({
  undo: { run: () => (manager.undo(), focus()) },
  redo: { run: () => (manager.redo(), focus()) },
});

export type WorkspaceCommandScope = "workspace" | "editor";
export type WorkspaceCommandGroup = "file" | "view" | "editor";

export type WorkspaceCommandId =
  | "palette.open"
  | "file.new"
  | "file.newFolder"
  | "file.open"
  | "file.save"
  | "file.compile"
  | "file.downloadPdf"
  | "file.download"
  | "view.splitRight"
  | "view.splitLeft"
  | "view.splitUp"
  | "view.splitDown"
  | "view.toggleBottom"
  | "panel.output"
  | `panel.${ToolPanelId}`
  | `editor.${EditorActionId}`;

export interface WorkspaceCommand {
  id: WorkspaceCommandId;
  label: string;
  group: WorkspaceCommandGroup;
  scope: WorkspaceCommandScope;
  hotkey?: Hotkey;
  /** Whether the command appears in the command palette. Defaults to true. */
  inPalette?: boolean;
  enabled?: () => boolean;
  run: () => void;
}

/** Browsers keep Mod+N, Mod+T and Mod+W to themselves. */
export const commandHotkeys: Partial<Record<WorkspaceCommandId, Hotkey>> = {
  "palette.open": "Mod+K",
  "file.new": "Mod+Alt+N",
  "file.newFolder": "Mod+Alt+Shift+N",
  "file.open": "Mod+P",
  "file.save": "Mod+S",
  "file.compile": "Mod+Shift+B",
  "view.splitRight": "Mod+\\",
  "view.splitLeft": "Mod+Alt+[Backslash]",
  "view.splitUp": "Mod+Alt+Shift+[Backslash]",
  "view.splitDown": "Mod+Shift+[Backslash]",
  "view.toggleBottom": "Mod+J",
  "panel.problems": "Mod+Shift+M",
  "panel.chats": "Mod+Shift+H",
  "panel.agent": "Mod+Shift+A",
  "panel.search": "Mod+Shift+F",
  "panel.outline": "Mod+Shift+O",
  "panel.symbols": "Mod+Shift+Y",
  "panel.git": "Mod+Shift+G",
  "panel.review": "Mod+Shift+R",
  "panel.project": "Mod+Shift+E",
  "panel.settings": "Mod+,",
  "editor.undo": "Mod+Z",
  "editor.redo": "Mod+Shift+Z",
  "editor.find": "Mod+F",
  "editor.format": "Alt+Shift+F",
  "editor.locate": "Mod+Alt+Enter",
  "editor.comment": "Mod+Alt+M",
  "editor.suggest": "Mod+Alt+G",
  "editor.ask": "Mod+Alt+A",
  "editor.bold": "Mod+B",
  "editor.italic": "Mod+I",
  "editor.code": "Mod+E",
  "editor.paragraph": "Mod+Alt+0",
  "editor.section": "Mod+Alt+2",
  "editor.subsection": "Mod+Alt+3",
  "editor.bullets": "Mod+Alt+8",
  "editor.numbering": "Mod+Alt+7",
};

/** Returns how a command's keys read on this person's computer. */
export function useShortcuts() {
  const format = useFormatForDisplay();
  return (id: WorkspaceCommandId) => {
    const hotkey = commandHotkeys[id];
    return hotkey ? format(hotkey) : "";
  };
}

export interface WorkspaceCommands {
  list: readonly WorkspaceCommand[];
  /** Runs a command unless it is unavailable, and says whether it ran. */
  run: (id: WorkspaceCommandId) => boolean;
}

export function createWorkspaceCommands(
  list: readonly WorkspaceCommand[],
): WorkspaceCommands {
  const byId = new Map(list.map((command) => [command.id, command]));
  return {
    list,
    run(id) {
      const command = byId.get(id);
      if (!command || command.enabled?.() === false) return false;
      command.run();
      return true;
    },
  };
}
