export const editorKeymaps = ["default", "vim"] as const;
export type EditorKeymap = (typeof editorKeymaps)[number];
export const editorKeymapLabels: Record<EditorKeymap, string> = {
  default: "Default",
  vim: "Vim",
};

/**
 * Ctrl and Alt chords each keymap binds, by physical key and in the app's
 * shortcut notation. Kept here, rather than read from the package, so shortcut
 * handling works before the keymap chunk loads. `keymaps.test.ts` checks the
 * list against the package.
 */
export const keymapChords: Record<EditorKeymap, readonly string[]> = {
  default: [],
  vim: [
    "Ctrl+[",
    "Ctrl+A",
    "Ctrl+B",
    "Ctrl+Backspace",
    "Ctrl+C",
    "Ctrl+D",
    "Ctrl+E",
    "Ctrl+Escape",
    "Ctrl+F",
    "Ctrl+I",
    "Ctrl+N",
    "Ctrl+O",
    "Ctrl+P",
    "Ctrl+Q",
    "Ctrl+R",
    "Ctrl+Space",
    "Ctrl+T",
    "Ctrl+U",
    "Ctrl+V",
    "Ctrl+W",
    "Ctrl+X",
    "Ctrl+Y",
  ],
};
