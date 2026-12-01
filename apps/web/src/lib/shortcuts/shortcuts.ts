import {
  AppHotkeysStore,
  areHotkeysEqual,
  checkHotkey,
  type CustomHotkeys,
  defineAppHotkeys,
  type Hotkey,
  type HotkeyPlatform,
} from "@tanstack/react-hotkeys";
import * as v from "valibot";

import { type EditorKeymap, keymapChords } from "#/lib/editor/keymaps/keymaps";

type ShortcutScope = "projects" | "workspace";

// Defaults follow VS Code unless a binding would take over an important
// browser or editor function. A null hotkey leaves the action unassigned.
// Actions with a scope fire only inside it, so they may share a binding with
// another scope's; the rest are global.
export const appHotkeys = defineAppHotkeys({
  settings: { hotkey: "Mod+,", meta: { name: "Settings" } },
  shortcuts: {
    hotkey: ["Mod+K", "Mod+S"],
    meta: { name: "Keyboard shortcuts" },
  },
  save: { hotkey: "Mod+S", meta: { name: "Save" } },
  saveWithoutCompiling: {
    hotkey: ["Mod+K", "S"],
    meta: { name: "Save without compiling" },
  },
  compile: { hotkey: "Mod+Shift+B", meta: { name: "Save & compile" } },
  cleanBuild: { hotkey: null, meta: { name: "Clean build" } },
  bold: { hotkey: "Mod+B", meta: { name: "Bold" } },
  italic: { hotkey: "Mod+I", meta: { name: "Italic" } },
  underline: { hotkey: "Mod+U", meta: { name: "Underline" } },
  heading0: { hotkey: "Mod+Alt+0", meta: { name: "Normal text" } },
  heading1: { hotkey: "Mod+Alt+1", meta: { name: "Heading 1" } },
  heading2: { hotkey: "Mod+Alt+2", meta: { name: "Heading 2" } },
  heading3: { hotkey: "Mod+Alt+3", meta: { name: "Heading 3" } },
  heading4: { hotkey: "Mod+Alt+4", meta: { name: "Heading 4" } },
  heading5: { hotkey: "Mod+Alt+5", meta: { name: "Heading 5" } },
  heading6: { hotkey: "Mod+Alt+6", meta: { name: "Heading 6" } },
  format: { hotkey: "Alt+Shift+F", meta: { name: "Format document" } },
  markdown: {
    hotkey: "Mod+Shift+V",
    meta: { name: "Open Markdown or SVG preview" },
  },
  nextTab: { hotkey: "Control+PageDown", meta: { name: "Next editor tab" } },
  previousTab: {
    hotkey: "Control+PageUp",
    meta: { name: "Previous editor tab" },
  },
  sidebar: { hotkey: "Mod+Alt+B", meta: { name: "Toggle sidebar" } },
  panel: { hotkey: "Mod+J", meta: { name: "Toggle panel" } },
  quickOpen: {
    hotkey: "Mod+P",
    meta: { name: "Go to file" },
    scope: "workspace" satisfies ShortcutScope,
  },
  commandPalette: {
    hotkey: "Mod+Shift+P",
    meta: { name: "Command palette" },
    scope: "workspace" satisfies ShortcutScope,
  },
  search: {
    hotkey: "Mod+P",
    meta: { name: "Search projects" },
    scope: "projects" satisfies ShortcutScope,
  },
  projectSearch: {
    hotkey: "Mod+Shift+F",
    meta: { name: "Search in project" },
  },
  pdfSearch: { hotkey: "Mod+F", meta: { name: "Search in PDF" } },
  newProject: {
    hotkey: ["N", "P"],
    meta: { name: "New project" },
    scope: "projects" satisfies ShortcutScope,
  },
});

// Types the app hotkey ids in TanStack Hotkeys. The core package must be a
// dependency so this augments it; runtime imports go through the React
// package, which re-exports the core, so only one copy loads.
declare module "@tanstack/hotkeys" {
  interface Register {
    appHotkeys: typeof appHotkeys;
  }
}

export type ShortcutAction = keyof typeof appHotkeys;
export const shortcutIds = Object.keys(appHotkeys).filter(
  (key): key is ShortcutAction => Object.hasOwn(appHotkeys, key),
);
/** The action's name, as menus and settings show it. */
export const shortcutLabel = (action: ShortcutAction) =>
  appHotkeys[action].meta?.name ?? action;

/** Actions that stay quiet while text is being typed. */
const ignoredWhileTyping: ReadonlySet<ShortcutAction> = new Set([
  "sidebar",
  "newProject",
]);
/** Whether an action also runs while text is being typed. */
export const runsWhileTyping = (action: ShortcutAction) =>
  !ignoredWhileTyping.has(action);

/**
 * The user's bindings that differ from the defaults, as keybindings are saved:
 * a chord such as `Mod+S`, a sequence such as `["Mod+K", "S"]`, or null for
 * an action they unassigned.
 */
export type ShortcutOverrides = CustomHotkeys<typeof appHotkeys>;

const hotkeySchema = v.pipe(
  v.union([
    v.pipe(v.string(), v.nonEmpty()),
    v.pipe(
      v.array(v.pipe(v.string(), v.nonEmpty())),
      v.minLength(2),
      v.maxLength(4),
    ),
  ]),
  v.check(
    (hotkey) => [hotkey].flat().every(Boolean) && checkHotkey(hotkey as Hotkey),
    "Record a key chord or a sequence of up to four keys.",
  ),
  v.transform((hotkey) => hotkey as Hotkey),
);
export const shortcutOverridesSchema = v.pipe(
  v.record(v.picklist(shortcutIds), v.nullable(hotkeySchema)),
  v.transform((overrides) => overrides as ShortcutOverrides),
);

const modifiers = ["Mod", "Ctrl", "Meta", "Alt", "Shift"];
export function normalizeBinding(value: string): string | null {
  const chords = value.trim().split(/\s+/);
  if (!value.trim() || chords.length > 4) return null;
  const result: string[] = [];
  for (const chord of chords) {
    const parts = chord.split("+");
    const key = parts.pop();
    if (
      !key ||
      !/^(?:[a-z0-9,./;='[\]\\`+-]|PageDown|PageUp|Enter|Space|Backspace|Delete|Arrow(?:Up|Down|Left|Right)|F(?:[1-9]|1[0-9]|2[0-4]))$/i.test(
        key,
      )
    )
      return null;
    if (
      parts.some((part) => !modifiers.includes(part)) ||
      new Set(parts).size !== parts.length
    )
      return null;
    result.push(
      [
        ...modifiers.filter((part) => parts.includes(part)),
        key.length === 1 ? key.toUpperCase() : key,
      ].join("+"),
    );
  }
  return result.join(" ");
}

/** A binding as the app writes it: chords separated by spaces, or "". */
export type ShortcutMap = Record<ShortcutAction, string>;

const modifierNames: Record<string, string> = {
  Control: "Ctrl",
  Ctrl: "Ctrl",
  Command: "Meta",
  Cmd: "Meta",
  Meta: "Meta",
  Option: "Alt",
  Alt: "Alt",
  CommandOrControl: "Mod",
  Mod: "Mod",
  Shift: "Shift",
};
/** Writes a hotkey as a binding, such as `Mod+K S`. */
export function bindingOf(hotkey: Hotkey | null | undefined): string {
  if (!hotkey) return "";
  const chords = typeof hotkey === "string" ? [hotkey] : hotkey;
  return (
    normalizeBinding(
      chords
        .map((chord) => {
          // "+" is a key as well as the separator, as in "Mod++".
          const parts = chord.endsWith("++")
            ? [...chord.slice(0, -2).split("+"), "+"]
            : chord.split("+");
          const key = parts.pop() ?? "";
          return [
            ...parts.map((part) => modifierNames[part] ?? part),
            key,
          ].join("+");
        })
        .join(" "),
    ) ?? ""
  );
}
/** Reads a binding back as a hotkey, or null for "". */
export function hotkeyOf(binding: string): Hotkey | null {
  const normalized = normalizeBinding(binding);
  if (!normalized) return null;
  const chords = normalized
    .split(" ")
    .map((chord) => chord.replace(/(^|\+)Ctrl(?=\+)/, "$1Control"));
  return (chords.length === 1 ? chords[0] : chords) as Hotkey;
}

export const defaultShortcuts = Object.fromEntries(
  shortcutIds.map((id) => [id, bindingOf(appHotkeys[id].defaultHotkey)]),
) as ShortcutMap;

/** Every action's binding with the user's overrides applied. */
export function effectiveShortcuts(overrides: ShortcutOverrides): ShortcutMap {
  const map = { ...defaultShortcuts };
  for (const id of shortcutIds)
    if (overrides[id] !== undefined) map[id] = bindingOf(overrides[id]);
  return map;
}

/** Gives an action a hotkey, or none. Its default removes the override. */
export function overrideShortcut(
  overrides: ShortcutOverrides,
  action: ShortcutAction,
  hotkey: Hotkey | null,
): ShortcutOverrides {
  const { [action]: _previous, ...rest } = overrides;
  const fallback = appHotkeys[action].defaultHotkey;
  const same =
    hotkey === null || fallback === null
      ? hotkey === fallback
      : areHotkeysEqual(hotkey, fallback);
  return same ? rest : { ...rest, [action]: hotkey };
}

/**
 * Pairs of actions whose bindings collide: in the same scope, or with a global
 * action, one binding equals the other or starts the other's sequence.
 */
export function shortcutConflicts(
  overrides: ShortcutOverrides,
  platform?: HotkeyPlatform,
) {
  const store = new AppHotkeysStore(appHotkeys, {
    customHotkeys: overrides,
    platform,
  });
  const conflicts: { first: ShortcutAction; second: ShortcutAction }[] = [];
  for (const [index, first] of shortcutIds.entries()) {
    const hotkey = store.get(first)?.hotkey;
    if (!hotkey) continue;
    for (const { id } of store.findConflicts(first, hotkey)) {
      const second = id as ShortcutAction;
      if (shortcutIds.indexOf(second) > index)
        conflicts.push({ first, second });
    }
  }
  return conflicts;
}

// Bindings that start with Ctrl, Meta, or Alt can run while typing, including
// sequences such as Mod+K S; unmodified first keys belong to the text.
export function startsWithModifier(binding: string) {
  return /^(?:Mod|Ctrl|Meta|Alt)\+/.test(binding);
}
export function isTypingTarget(target: EventTarget | null) {
  return (
    target instanceof Element &&
    !!target.closest(
      "input, textarea, select, [contenteditable=true], .cm-editor, [role=textbox]",
    )
  );
}

export const isMac = () =>
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform);

const macKeys: Record<string, string> = {
  Mod: "⌘",
  Meta: "⌘",
  Ctrl: "⌃",
  Alt: "⌥",
  Shift: "⇧",
};
const keyLabels: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  PageUp: "PgUp",
  PageDown: "PgDn",
};

/** A binding as menus show it, such as ⇧⌘P or Ctrl+Shift+P. */
export function bindingLabel(binding: string, mac: boolean) {
  return binding
    .split(" ")
    .map((chord) => {
      const parts = chord.split("+");
      const key = parts.pop() ?? "";
      const label = keyLabels[key] ?? key;
      return mac
        ? // Apple's order, with Command next to the key.
          ["Ctrl", "Alt", "Shift", "Mod", "Meta"]
            .filter((part) => parts.includes(part))
            .map((part) => macKeys[part])
            .join("") + label
        : [
            ...parts.map((part) => (part === "Mod" ? "Ctrl" : part)),
            label,
          ].join("+");
    })
    .join(" ");
}

/** A single chord for aria-keyshortcuts, which has no sequences. */
export function bindingKeyShortcuts(binding: string, mac: boolean) {
  if (!binding || binding.includes(" ")) return undefined;
  return binding
    .replace("Mod", mac ? "Meta" : "Control")
    .replace("Ctrl", "Control");
}

/** Actions that keep their binding inside a Vim or Emacs editor. */
const keymapProtectedActions: ReadonlySet<ShortcutAction> = new Set([
  "save",
  "compile",
  "cleanBuild",
  "nextTab",
  "previousTab",
]);
/**
 * Whether an action gives its binding to the editor's Vim or Emacs keymap
 * while focus is in the editor, because its first chord is one the keymap
 * uses. Protected actions never yield, so they win over the keymap.
 */
export function yieldsToKeymap(
  action: ShortcutAction,
  binding: string,
  keymap: EditorKeymap,
  mac: boolean,
) {
  if (!binding || keymap === "default" || keymapProtectedActions.has(action))
    return false;
  const [first = ""] = binding.split(" ");
  const chord = normalizeBinding(
    first.replaceAll("Mod", mac ? "Meta" : "Ctrl"),
  );
  return !!chord && keymapChords[keymap].includes(chord);
}
