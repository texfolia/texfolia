import * as v from "valibot";

import { type EditorKeymap, keymapChords } from "#/lib/editor/keymaps/keymaps";

type ShortcutDefinition = {
  label: string;
  binding: string;
  /** Whether it also runs while text is being typed. */
  typing: boolean;
  /** Where it applies, when not everywhere. */
  scope?: "projects" | "workspace";
};

// Defaults follow VS Code unless a binding would take over an important
// browser or editor function. An empty binding leaves the action unassigned.
export const shortcutActions = {
  settings: { label: "Settings", binding: "Mod+,", typing: true },
  shortcuts: {
    label: "Keyboard shortcuts",
    binding: "Mod+K Mod+S",
    typing: true,
  },
  save: { label: "Save", binding: "Mod+S", typing: true },
  saveWithoutCompiling: {
    label: "Save without compiling",
    binding: "Mod+K S",
    typing: true,
  },
  compile: { label: "Save & compile", binding: "Mod+Shift+B", typing: true },
  cleanBuild: { label: "Clean build", binding: "", typing: true },
  bold: { label: "Bold", binding: "Mod+B", typing: true },
  italic: { label: "Italic", binding: "Mod+I", typing: true },
  underline: { label: "Underline", binding: "Mod+U", typing: true },
  heading0: { label: "Normal text", binding: "Mod+Alt+0", typing: true },
  heading1: { label: "Heading 1", binding: "Mod+Alt+1", typing: true },
  heading2: { label: "Heading 2", binding: "Mod+Alt+2", typing: true },
  heading3: { label: "Heading 3", binding: "Mod+Alt+3", typing: true },
  heading4: { label: "Heading 4", binding: "Mod+Alt+4", typing: true },
  heading5: { label: "Heading 5", binding: "Mod+Alt+5", typing: true },
  heading6: { label: "Heading 6", binding: "Mod+Alt+6", typing: true },
  format: { label: "Format document", binding: "Alt+Shift+F", typing: true },
  markdown: {
    label: "Open Markdown or SVG preview",
    binding: "Mod+Shift+V",
    typing: true,
  },
  nextTab: { label: "Next editor tab", binding: "Ctrl+PageDown", typing: true },
  previousTab: {
    label: "Previous editor tab",
    binding: "Ctrl+PageUp",
    typing: true,
  },
  sidebar: { label: "Toggle sidebar", binding: "Mod+Alt+B", typing: false },
  panel: { label: "Toggle panel", binding: "Mod+J", typing: true },
  quickOpen: {
    label: "Go to file",
    binding: "Mod+P",
    typing: true,
    scope: "workspace",
  },
  commandPalette: {
    label: "Command palette",
    binding: "Mod+Shift+P",
    typing: true,
    scope: "workspace",
  },
  search: {
    label: "Search projects",
    binding: "Mod+P",
    typing: true,
    scope: "projects",
  },
  projectSearch: {
    label: "Search in project",
    binding: "Mod+Shift+F",
    typing: true,
  },
  newProject: {
    label: "New project",
    binding: "N P",
    typing: false,
    scope: "projects",
  },
} as const satisfies Record<string, ShortcutDefinition>;
export type ShortcutAction = keyof typeof shortcutActions;
export const shortcutIds = Object.keys(shortcutActions).filter(
  (key): key is ShortcutAction => Object.hasOwn(shortcutActions, key),
);
export const shortcutActionSchema = v.picklist(shortcutIds);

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
      !/^(?:[a-z0-9,./;='[\]\\`-]|PageDown|PageUp|Enter|Space|Backspace|Delete|Arrow(?:Up|Down|Left|Right)|F(?:[1-9]|1[0-9]|2[0-4]))$/i.test(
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
export const bindingSchema = v.pipe(
  v.string(),
  v.rawTransform(({ dataset: { value }, addIssue, NEVER }) => {
    if (!value.trim()) return "";
    const binding = normalizeBinding(value);
    if (binding) return binding;
    addIssue({
      message: "Record a key chord or a sequence of up to four keys.",
    });
    return NEVER;
  }),
);
export type ShortcutMap = Record<ShortcutAction, string>;
// The actions are constants, so their keys are complete.
export const defaultShortcuts = Object.fromEntries(
  shortcutIds.map((id) => [id, shortcutActions[id].binding]),
) as ShortcutMap;
/**
 * Stored shortcuts. Actions added since they were stored get their default
 * binding, or none where that would take over a binding already in use.
 */
export const shortcutMapSchema = v.pipe(
  v.record(shortcutActionSchema, bindingSchema),
  v.transform((stored): ShortcutMap => {
    const map = { ...defaultShortcuts, ...stored };
    for (const { first, second } of shortcutConflicts(map))
      for (const added of [first, second])
        if (stored[added] === undefined) map[added] = "";
    return map;
  }),
);

const scopeOf = (id: ShortcutAction): ShortcutDefinition["scope"] => {
  const action: ShortcutDefinition = shortcutActions[id];
  return action.scope;
};

export function shortcutConflicts(map: ShortcutMap) {
  const conflicts: { first: ShortcutAction; second: ShortcutAction }[] = [];
  for (const [index, first] of shortcutIds.entries()) {
    for (const second of shortcutIds.slice(index + 1)) {
      if (!map[first] || !map[second]) continue;
      const scopes = [scopeOf(first), scopeOf(second)];
      if (scopes[0] && scopes[1] && scopes[0] !== scopes[1]) continue;
      // Mod and explicit Ctrl/Meta can resolve to the same physical key.
      const variants = (binding: string) => [
        binding.replaceAll("Mod", "Ctrl"),
        binding.replaceAll("Mod", "Meta"),
      ];
      if (
        variants(map[first]).some((a) =>
          variants(map[second]).some(
            (b) => a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `),
          ),
        )
      )
        conflicts.push({ first, second });
    }
  }
  return conflicts;
}

export function eventChord(
  event: Pick<
    KeyboardEvent,
    "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"
  >,
  mac: boolean,
): string | null {
  if (
    ["Control", "Meta", "Alt", "Shift", "Dead", "Unidentified"].includes(
      event.key,
    )
  )
    return null;
  let key = event.code.startsWith("Digit")
    ? event.code.slice(5)
    : event.code.startsWith("Key")
      ? event.code.slice(3)
      : event.key === " "
        ? "Space"
        : event.key;
  if (key.length === 1) key = key.toUpperCase();
  return [
    mac ? event.metaKey && "Mod" : event.ctrlKey && "Mod",
    mac ? event.ctrlKey && "Ctrl" : event.metaKey && "Meta",
    event.altKey && "Alt",
    event.shiftKey && "Shift",
    key,
  ]
    .filter(Boolean)
    .join("+");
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

export function createSequenceMatcher() {
  let prefix = "";
  let lastKeyAt = 0;
  return {
    reset() {
      prefix = "";
    },
    pending(now: number) {
      return !!prefix && now - lastKeyAt <= 1000;
    },
    match(
      chord: string,
      bindings: { id: ShortcutAction; binding: string }[],
      now: number,
    ) {
      if (now - lastKeyAt > 1000) prefix = "";
      lastKeyAt = now;
      const candidate = prefix ? `${prefix} ${chord}` : chord;
      let matches = bindings.filter(
        ({ binding }) =>
          binding === candidate || binding.startsWith(`${candidate} `),
      );
      if (!matches.length && prefix)
        matches = bindings.filter(
          ({ binding }) => binding === chord || binding.startsWith(`${chord} `),
        );
      const complete = matches.find(
        ({ binding }) => binding === candidate || binding === chord,
      );
      prefix = complete
        ? ""
        : matches.length
          ? matches[0]?.binding.startsWith(`${candidate} `)
            ? candidate
            : chord
          : "";
      return { action: complete?.id, pending: !!prefix };
    },
  };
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
export const keymapProtectedActions: ReadonlySet<ShortcutAction> = new Set([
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
