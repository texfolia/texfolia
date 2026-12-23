import {
  type CreateHotkeyDefinition,
  createHotkeys,
  formatForDisplay,
  type Hotkey,
} from "@tanstack/svelte-hotkeys";

import type { ToolPanelId } from "./dock-layout.ts";

export const editorActionLabels = {
  find: "Find in file",
  format: "Format document",
  locate: "Show in PDF",
  comment: "Add review comment",
  suggest: "Propose text suggestion",
  bold: "Bold",
  italic: "Italic",
  code: "Code",
  paragraph: "Paragraph",
  section: "Section",
  subsection: "Subsection",
  bullets: "Bulleted list",
  numbering: "Numbered list",
};
export type EditorActionId = keyof typeof editorActionLabels;

export type WorkspaceCommandScope = "workspace" | "editor";
export type WorkspaceCommandGroup = "file" | "view" | "editor";

export type WorkspaceCommandId =
  | "palette.open"
  | "file.save"
  | "file.compile"
  | "view.toggleBottom"
  | "panel.problems"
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

export const COMMAND_HOTKEYS = {
  "palette.open": "Mod+K",
  "file.save": "Mod+S",
  "file.compile": "Mod+Shift+B",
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
  "editor.find": "Mod+F",
  "editor.format": "Alt+Shift+F",
  "editor.locate": "Mod+Alt+Enter",
  "editor.comment": "Mod+Alt+M",
  "editor.suggest": "Mod+Alt+G",
  "editor.bold": "Mod+B",
  "editor.italic": "Mod+I",
  "editor.code": "Mod+E",
  "editor.paragraph": "Mod+Alt+0",
  "editor.section": "Mod+Alt+2",
  "editor.subsection": "Mod+Alt+3",
  "editor.bullets": "Mod+Alt+8",
  "editor.numbering": "Mod+Alt+7",
} as const satisfies Partial<Record<WorkspaceCommandId, Hotkey>>;

export function formatCommandShortcut(hotkey: Hotkey | undefined): string {
  if (!hotkey) return "";
  return formatForDisplay(hotkey);
}

export interface WorkspaceCommandRegistry {
  list: readonly WorkspaceCommand[];
  byId: ReadonlyMap<WorkspaceCommandId, WorkspaceCommand>;
  run(id: WorkspaceCommandId): boolean;
  shortcut(id: WorkspaceCommandId): string;
  hotkey(id: WorkspaceCommandId): Hotkey | undefined;
}

export function createWorkspaceCommands(
  commands: readonly WorkspaceCommand[],
): WorkspaceCommandRegistry {
  const byId = new Map<WorkspaceCommandId, WorkspaceCommand>(
    commands.map((cmd) => [cmd.id, cmd]),
  );
  return {
    list: commands,
    byId,
    run(id) {
      const cmd = byId.get(id);
      if (!cmd) return false;
      if (cmd.enabled && !cmd.enabled()) return false;
      cmd.run();
      return true;
    },
    shortcut(id) {
      return formatCommandShortcut(byId.get(id)?.hotkey);
    },
    hotkey(id) {
      return byId.get(id)?.hotkey;
    },
  };
}

/**
 * Registers all workspace-scoped and editor-scoped commands with
 * `@tanstack/svelte-hotkeys`. Preserves CodeMirror/Vim and native inputs:
 * - Editor-scoped commands only fire when enabled and never override plain
 *   typing or Vim normal-mode keys.
 * - Workspace-scoped Mod+ shortcuts work globally (including while focused in
 *   CodeMirror), while `editor.find` / formatting chords defer to CodeMirror
 *   when not registered globally.
 */
export function registerWorkspaceCommandHotkeys(
  getCommands: () => readonly WorkspaceCommand[],
  opts: { onEscape?: () => void; isEscapeEnabled?: () => boolean } = {},
) {
  createHotkeys(() => {
    const defs: CreateHotkeyDefinition[] = [];
    for (const cmd of getCommands()) {
      if (!cmd.hotkey) continue;
      // Let CodeMirror / TipTap own standard inline formatting & find bindings
      // natively while still showing them in the command palette.
      if (
        cmd.id === "editor.find" ||
        cmd.id === "editor.bold" ||
        cmd.id === "editor.italic" ||
        cmd.id === "editor.code"
      ) {
        continue;
      }
      defs.push({
        hotkey: cmd.hotkey,
        callback: () => {
          if (cmd.enabled && !cmd.enabled()) return;
          cmd.run();
        },
        options: {
          enabled: cmd.enabled ? cmd.enabled() : true,
          ignoreInputs: cmd.scope === "editor",
          preventDefault: true,
        },
      });
    }
    if (opts.onEscape) {
      defs.push({
        hotkey: "Escape",
        callback: () => opts.onEscape?.(),
        options: {
          enabled: opts.isEscapeEnabled ? opts.isEscapeEnabled() : false,
          ignoreInputs: true,
          preventDefault: false,
        },
      });
    }
    return defs;
  });
}
