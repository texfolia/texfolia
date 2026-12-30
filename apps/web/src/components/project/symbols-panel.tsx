import { useState } from "react";

import { SearchInput } from "#components/search-input.tsx";
import { Badge } from "#components/ui/badge.tsx";
import { searchLatexSymbols } from "#lib/editor/symbols/catalog.ts";
import { useWorkspace } from "#lib/projects/workspace-context.ts";

export function ProjectSymbolsPanel() {
  const workspace = useWorkspace();
  const [query, setQuery] = useState("");
  const matches = searchLatexSymbols(query).slice(0, 120);

  function insert(command: string) {
    const insertText = workspace.editorActions?.insertText;
    if (!insertText) {
      workspace.update({ statusText: "Open a text file to insert symbols." });
      return;
    }
    insertText(command);
    workspace.update({ mobilePage: "editor" });
  }

  return (
    <section
      aria-label="Symbols"
      className="bg-background flex h-full min-h-0 flex-col"
    >
      <div className="flex flex-col gap-3 p-3">
        <SearchInput
          type="search"
          value={query}
          onValueChange={setQuery}
          aria-label="Search symbols"
          placeholder="alpha, sum, arrow…"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-auto overscroll-none p-2">
        {matches.length === 0 ? (
          <p className="text-muted-foreground p-2 text-xs">No results</p>
        ) : (
          <div className="flex flex-col gap-1">
            {matches.map(({ command, name }) => (
              <button
                key={`${command}:${name}`}
                type="button"
                className="hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs"
                onClick={() => insert(command)}
              >
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <Badge variant="secondary">{command}</Badge>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
