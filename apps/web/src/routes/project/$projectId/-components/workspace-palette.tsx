import { useHotkey } from "@tanstack/react-hotkeys";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@texfolia/ui/components/command";
import { type ReactNode, useMemo, useRef, useState } from "react";

import {
  appHotkeys,
  bindingLabel,
  isMac,
  type ShortcutAction,
} from "#/lib/shortcuts/shortcuts";
import { useShortcuts } from "#/lib/shortcuts/shortcuts-provider";
import { fuzzyFilter } from "#/lib/workspace/fuzzy";

export type PaletteMode = "files" | "commands";
export type PaletteFile = {
  path: string;
  /** Opens the file, at a line when it has lines. */
  open: (line?: number, column?: number) => void;
};
export type WorkspaceCommand = {
  label: string;
  shortcut?: ShortcutAction;
  disabled?: boolean;
  run: () => void;
};

const maxResults = 50;
const commandPrefix = ">";

/** Text with the characters that the query matched in bold. */
function Highlighted({
  text,
  from = 0,
  positions,
}: {
  text: string;
  /** Where `text` starts in the string that was searched. */
  from?: number;
  positions: ReadonlySet<number>;
}) {
  const parts: { text: string; matched: boolean }[] = [];
  for (let index = 0; index < text.length; index++) {
    const matched = positions.has(from + index);
    const last = parts.at(-1);
    if (last?.matched === matched) last.text += text[index];
    else parts.push({ text: text[index] ?? "", matched });
  }
  return parts.map(({ text, matched }, index) =>
    matched ? (
      <b key={index} className="text-foreground font-semibold">
        {text}
      </b>
    ) : (
      text
    ),
  );
}

type Result = {
  key: string;
  content: ReactNode;
  shortcut?: string;
  run: () => void;
};

/** Go to file, and the command palette behind a leading `>`. */
export function WorkspacePalette({
  request,
  files,
  commands,
  onClose,
}: {
  /** The mode to open in, or null while closed. */
  request: { mode: PaletteMode; sequence: number } | null;
  /** Read while open, in the order to list them without a query. */
  files: () => PaletteFile[];
  commands: () => WorkspaceCommand[];
  onClose: () => void;
}) {
  // Runs after the dialog has closed and given its focus back.
  const chosen = useRef<() => void>(null);
  return (
    <CommandDialog
      open={!!request}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onOpenChangeComplete={(open) => {
        const run = chosen.current;
        chosen.current = null;
        if (!open) run?.();
      }}
      title="Go to file or run a command"
      description={`Type to filter. Start with ${commandPrefix} for commands, and end a file with a colon and a line number to go to that line.`}
      className="top-[12%] sm:max-w-xl"
    >
      {request && (
        <Palette
          key={request.sequence}
          mode={request.mode}
          files={files}
          commands={commands}
          onRun={(run) => {
            chosen.current = run;
            onClose();
          }}
        />
      )}
    </CommandDialog>
  );
}

function Palette({
  mode,
  files,
  commands,
  onRun,
}: {
  mode: PaletteMode;
  files: () => PaletteFile[];
  commands: () => WorkspaceCommand[];
  onRun: (run: () => void) => void;
}) {
  const shortcuts = useShortcuts();
  const palette = useRef<HTMLDivElement>(null);
  // Dialogs keep the workspace's shortcuts from running, so the browser would
  // print for Mod+P. Inside the palette they switch between files and commands.
  const inPalette = { target: palette, ignoreInputs: false } as const;
  useHotkey(appHotkeys.quickOpen, () => change(""), inPalette);
  useHotkey(appHotkeys.commandPalette, () => change(commandPrefix), inPalette);
  const [query, setQuery] = useState(mode === "commands" ? commandPrefix : "");
  const [mac] = useState(isMac);

  const inCommands = query.startsWith(commandPrefix);
  // Read once: what is listed must not move while it is being chosen.
  const [available] = useState(() => ({
    files: files(),
    commands: commands(),
  }));
  const results = useMemo<Result[]>(() => {
    if (inCommands)
      return fuzzyFilter(
        query.slice(commandPrefix.length),
        available.commands.filter(({ disabled }) => !disabled),
        ({ label }) => label,
      ).map(({ item, positions }) => ({
        key: item.label,
        content: (
          <span className="min-w-0 flex-1 truncate">
            <Highlighted text={item.label} positions={new Set(positions)} />
          </span>
        ),
        shortcut: item.shortcut ? shortcuts[item.shortcut] : undefined,
        run: item.run,
      }));
    const { text, line, column } = parseFileQuery(query);
    return fuzzyFilter(text, available.files, ({ path }) => path).map(
      ({ item, positions }) => {
        const nameStart = item.path.lastIndexOf("/") + 1;
        const matched = new Set(positions);
        return {
          key: item.path,
          content: (
            <>
              <span className="shrink-0">
                <Highlighted
                  text={item.path.slice(nameStart)}
                  from={nameStart}
                  positions={matched}
                />
              </span>
              <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
                <Highlighted
                  text={item.path.slice(0, Math.max(0, nameStart - 1))}
                  positions={matched}
                />
              </span>
            </>
          ),
          run: () => item.open(line, column),
        };
      },
    );
  }, [inCommands, query, available, shortcuts]);
  const shown = results.slice(0, maxResults);
  // The ranking is ours (shouldFilter is off), and so is the selection: an
  // uncontrolled cmdk picks and scrolls to its own item on mount.
  const [active, setActive] = useState(shown[0]?.key ?? "");
  const selected = shown.some(({ key }) => key === active)
    ? active
    : (shown[0]?.key ?? "");
  function change(next: string) {
    setQuery(next);
    setActive("");
  }
  return (
    <Command
      shouldFilter={false}
      loop
      value={selected}
      onValueChange={setActive}
      ref={palette}
    >
      <CommandInput
        autoFocus
        aria-label={inCommands ? "Command" : "File"}
        spellCheck={false}
        placeholder="Go to file, or type > for commands"
        value={query}
        onValueChange={change}
      />
      <CommandList
        aria-label={inCommands ? "Commands" : "Files"}
        className="max-h-80"
      >
        <CommandEmpty>
          {inCommands ? "No matching commands." : "No matching files."}
        </CommandEmpty>
        {shown.length > 0 && (
          <CommandGroup heading={inCommands ? "Commands" : "Files"}>
            {shown.map((result) => (
              <CommandItem
                key={result.key}
                value={result.key}
                onSelect={() => onRun(result.run)}
              >
                {result.content}
                {result.shortcut && (
                  <CommandShortcut aria-hidden>
                    {bindingLabel(result.shortcut, mac)}
                  </CommandShortcut>
                )}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
      <p role="status" className="sr-only">
        {shown.length
          ? `${results.length} ${results.length === 1 ? "result" : "results"}`
          : inCommands
            ? "No matching commands."
            : "No matching files."}
      </p>
    </Command>
  );
}

/** Splits `chapter.tex:12:3` into what to find and where to go. */
export function parseFileQuery(query: string) {
  const match = /^(.*?):(\d+)?(?::(\d+)?)?$/.exec(query.trim());
  return {
    text: match?.[1] ?? query.trim(),
    line: match?.[2] ? Number(match[2]) : undefined,
    column: match?.[3] ? Number(match[3]) : undefined,
  };
}
