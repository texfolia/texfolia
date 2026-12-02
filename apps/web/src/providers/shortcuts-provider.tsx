import {
  HotkeysProvider,
  useAppHotkeys,
  useHotkey,
} from "@tanstack/react-hotkeys";
import type { EditorKeymap } from "@texfolia/codemirror-keymaps";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useMemo,
  useRef,
} from "react";

import {
  appHotkeys,
  bindingOf,
  isMac,
  isTypingTarget,
  runsWhileTyping,
  type ShortcutAction,
  shortcutIds,
  type ShortcutMap,
  type ShortcutOverrides,
  startsWithModifier,
  yieldsToKeymap,
} from "#/lib/shortcuts/shortcuts";

// The key press being dispatched. A window capture listener sees it before
// any hotkey, so each hotkey can tell where focus was when it was pressed.
let pressed: KeyboardEvent | null = null;
let tracking = false;
function trackKeyPresses() {
  if (tracking || typeof window === "undefined") return;
  tracking = true;
  window.addEventListener(
    "keydown",
    (event) => {
      pressed = event;
    },
    true,
  );
}

/**
 * Whether an action may run for the key press being dispatched. Alert dialogs
 * and the shortcut recorder take every key; other dialogs only let Settings
 * through. While text is being typed, only actions that allow it and whose
 * binding starts with a modifier run. In a Vim or Emacs editor, actions give
 * the keys those keymaps use back to the editor.
 */
function allowed(
  action: ShortcutAction,
  binding: string,
  keymap: EditorKeymap,
) {
  const target = pressed?.target;
  if (!(target instanceof Element)) return true;
  if (target.closest('[role="alertdialog"], [data-shortcut-recorder]'))
    return false;
  if (
    target.closest('[role="dialog"]') &&
    action !== "settings" &&
    action !== "shortcuts"
  )
    return false;
  if (
    isTypingTarget(target) &&
    !(runsWhileTyping(action) && startsWithModifier(binding))
  )
    return false;
  return !(
    target.closest(".cm-editor[data-keymap]") &&
    yieldsToKeymap(action, binding, keymap, isMac())
  );
}

const KeymapContext = createContext<RefObject<EditorKeymap> | null>(null);

/**
 * The app's shortcut registry: every action from `appHotkeys`, with the user's
 * overrides applied. Nest `ShortcutScope` for actions that only run on one page.
 */
export function ShortcutsProvider({
  overrides,
  editorKeymap = "default",
  children,
}: {
  overrides: ShortcutOverrides;
  // Inside the editor, Vim and Emacs keep the keys they use. See yieldsToKeymap.
  editorKeymap?: EditorKeymap;
  children: ReactNode;
}) {
  trackKeyPresses();
  const keymap = useRef(editorKeymap);
  keymap.current = editorKeymap;
  return (
    <HotkeysProvider
      appHotkeys={appHotkeys}
      customHotkeys={overrides}
      defaultOptions={{
        // Before the editor's own key handlers, like the app's menus.
        hotkey: {
          capture: true,
          ignoreInputs: false,
          ignoreDefaultPrevented: true,
          requireReset: true,
        },
      }}
    >
      <KeymapContext value={keymap}>{children}</KeymapContext>
    </HotkeysProvider>
  );
}

/** Activates the actions that belong to a page, such as the workspace's. */
export function ShortcutScope({
  scope,
  children,
}: {
  scope: "projects" | "workspace";
  children: ReactNode;
}) {
  return <HotkeysProvider scope={scope}>{children}</HotkeysProvider>;
}

/** Runs an action when its binding is pressed, in `target` if one is given. */
export function useAppShortcut(
  action: ShortcutAction,
  run: () => void,
  options: { target?: RefObject<HTMLElement | null>; enabled?: boolean } = {},
) {
  const keymap = useContext(KeymapContext);
  const binding = bindingOf(useAppHotkeys()[action].hotkey);
  const enabled = options.enabled !== false;
  useHotkey(appHotkeys[action], () => run(), {
    // An undefined target waits for an element; without one, the document.
    ...(options.target && { target: options.target }),
    enabled: () =>
      enabled && allowed(action, binding, keymap?.current ?? "default"),
  });
}

/** Every action's binding as the user set it, such as `Mod+K S`, or "". */
export function useShortcuts(): ShortcutMap {
  const hotkeys = useAppHotkeys();
  return useMemo(
    () =>
      Object.fromEntries(
        shortcutIds.map((id) => [id, bindingOf(hotkeys[id].hotkey)]),
      ) as ShortcutMap,
    [hotkeys],
  );
}
