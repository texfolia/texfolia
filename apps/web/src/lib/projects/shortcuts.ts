import type { ToolPanelId } from "./dock-layout";

export const projectShortcuts = {
  palette: "Mod+K",
  save: "Mod+S",
  compile: "Mod+Shift+B",
  bottom: "Mod+J",
  problems: "Mod+Shift+M",
} as const;

export const toolShortcuts = {
  chats: "Mod+Shift+H",
  agent: "Mod+Shift+A",
  search: "Mod+Shift+F",
  outline: "Mod+Shift+O",
  symbols: "Mod+Shift+Y",
  git: "Mod+Shift+G",
  review: "Mod+Shift+R",
  project: "Mod+Shift+E",
  settings: "Mod+,",
} as const satisfies Record<ToolPanelId, string>;

export const editorShortcuts = {
  find: "Mod+F",
  format: "Alt+Shift+F",
  locate: "Mod+Alt+Enter",
  comment: "Mod+Alt+M",
  suggest: "Mod+Alt+G",
  bold: "Mod+B",
  italic: "Mod+I",
  code: "Mod+E",
  paragraph: "Mod+Alt+0",
  section: "Mod+Alt+2",
  subsection: "Mod+Alt+3",
  bullets: "Mod+Alt+8",
  numbering: "Mod+Alt+7",
} as const;

export type EditorActionId = keyof typeof editorShortcuts;

export const fileShortcuts = {
  cut: "Mod+X",
  copy: "Mod+C",
  paste: "Mod+V",
  duplicate: "Mod+D",
  "copy-path": "Mod+Alt+C",
  rename: "F2",
  delete: "Delete",
  undo: "Mod+Z",
  redo: "Mod+Shift+Z",
} as const;

export const alternateFileDelete = "Mod+Backspace";
