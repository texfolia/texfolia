import type { Hotkey } from "@tanstack/hotkeys";
import {
  useFormatForDisplay,
  useHotkeyRecorder,
} from "@tanstack/react-hotkeys";
import { Button } from "@texfolia/ui/components/button";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from "@texfolia/ui/components/item";
import { Kbd } from "@texfolia/ui/components/kbd";
import { useEffect, useState } from "react";

import { editorKeymapLabels } from "#/lib/editor/keymaps/keymaps";
import { useSettings } from "#/lib/settings/settings-provider";
import { draftOf } from "#/lib/settings/settings-store";
import {
  appHotkeys,
  bindingOf,
  effectiveShortcuts,
  isMac,
  overrideShortcut,
  type ShortcutAction,
  shortcutConflicts,
  shortcutIds,
  shortcutLabel,
  yieldsToKeymap,
} from "#/lib/shortcuts/shortcuts";

export function ShortcutSettings() {
  const { shortcuts, setDraft } = useSettings((state) => ({
    shortcuts: draftOf(state).shortcuts,
    setDraft: state.setDraft,
  }));
  const [recording, setRecording] = useState<ShortcutAction | null>(null);
  const conflicts = shortcutConflicts(shortcuts);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-medium">Keyboard shortcuts</h3>
          <p className="text-muted-foreground mt-1 text-sm">
            Mod is ⌘ on Mac and Ctrl on Windows or Linux.
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            setRecording(null);
            setDraft("shortcuts", {});
          }}
        >
          Reset all
        </Button>
      </div>
      <p className="text-muted-foreground text-sm">
        Choose Record, press a chord or a sequence of up to four keys, then
        Enter. Escape cancels recording. While typing, only bindings that start
        with Mod, Ctrl, or Alt run, including sequences such as Mod+K S. Only
        changed bindings are saved, so the rest follow new defaults.
      </p>
      {conflicts.length > 0 && (
        <p role="alert" className="text-destructive text-sm">
          Resolve conflicting bindings before applying:{" "}
          {conflicts
            .map(
              ({ first, second }) =>
                `${shortcutLabel(first)} and ${shortcutLabel(second)}`,
            )
            .join("; ")}
          .
        </p>
      )}
      {shortcutIds.map((action) => (
        <ShortcutRow
          key={action}
          action={action}
          conflicting={conflicts.some(
            ({ first, second }) => first === action || second === action,
          )}
          recording={recording === action}
          onRecording={(on) => setRecording(on ? action : null)}
        />
      ))}
      <Item variant="outline">
        <ItemContent>
          <ItemTitle>Browser and editor defaults</ItemTitle>
          <ItemDescription>
            Copy, cut, paste, select all, undo, redo, find, find next/previous,
            find and replace, and Tab / Shift+Tab indentation use your browser
            and editor’s built-in bindings.
          </ItemDescription>
        </ItemContent>
      </Item>
    </div>
  );
}

function ShortcutRow({
  action,
  conflicting,
  recording,
  onRecording,
}: {
  action: ShortcutAction;
  conflicting: boolean;
  recording: boolean;
  onRecording: (recording: boolean) => void;
}) {
  const { overrides, keymap, setDraft } = useSettings((state) => ({
    overrides: draftOf(state).shortcuts,
    keymap: draftOf(state).editor.keymap,
    setDraft: state.setDraft,
  }));
  const format = useFormatForDisplay();
  const binding = effectiveShortcuts(overrides)[action];
  const hotkey =
    overrides[action] === undefined ? undefined : overrides[action];
  const mac = isMac();
  const label = shortcutLabel(action);
  const change = (next: Hotkey | null) =>
    setDraft("shortcuts", overrideShortcut(overrides, action, next));
  const recorder = useHotkeyRecorder({
    maxSteps: 4,
    onRecord: (recorded) => {
      change(recorded);
      onRecording(false);
    },
    onCancel: () => onRecording(false),
  });
  const { isRecording, startRecording, stopRecording } = recorder;
  // One row records at a time.
  useEffect(() => {
    if (!recording && isRecording) stopRecording();
  }, [recording, isRecording, stopRecording]);
  // Keys the app's own notation cannot write, such as a recorded physical key.
  const shown = binding || (hotkey ? [format(hotkey)].flat(2).join(" ") : "");
  return (
    <Item variant="outline" aria-invalid={conflicting}>
      <ItemContent>
        <ItemTitle>{label}</ItemTitle>
        <Kbd className="h-auto w-fit whitespace-normal">
          {isRecording
            ? recorder.steps
                .map((step) => bindingOf(step) || step)
                .join(" → ") || "Press keys…"
            : shown.replaceAll(" ", " → ") || "Unassigned"}
        </Kbd>
        {yieldsToKeymap(action, binding, keymap, mac) && (
          <ItemDescription>
            Runs outside the editor. In the editor, {editorKeymapLabels[keymap]}{" "}
            uses this key.
          </ItemDescription>
        )}
      </ItemContent>
      <div className="flex gap-2">
        <Button
          variant="outline"
          data-shortcut-recorder
          aria-label={`${isRecording ? "Recording…" : "Record"} ${label}`}
          aria-pressed={isRecording}
          onClick={() => {
            onRecording(true);
            startRecording();
          }}
          onBlur={() => {
            if (isRecording) recorder.cancelRecording();
          }}
        >
          {isRecording ? "Recording…" : "Record"}
        </Button>
        <Button
          variant="ghost"
          aria-label={`Clear ${label}`}
          disabled={!binding && !hotkey}
          onClick={() => change(null)}
        >
          Clear
        </Button>
        <Button
          variant="ghost"
          aria-label={`Reset ${label}`}
          onClick={() => change(appHotkeys[action].defaultHotkey)}
        >
          Reset
        </Button>
      </div>
    </Item>
  );
}
