import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createMemo, createSignal, For } from "solid-js";

import { Button } from "~/components/ui/button";
import {
  searchLatexSymbols,
  type LatexSymbol,
} from "~/lib/editor/symbols/catalog";
import {
  addLatexPackage,
  insertLatexSymbol,
} from "~/lib/editor/symbols/symbols";
import { useProject } from "~/providers/project-provider";

export function ProjectSymbolsPanel() {
  const project = useProject();
  const [query, setQuery] = createSignal("");
  const matches = createMemo(() => searchLatexSymbols(query()).slice(0, 120));

  function insert(symbol: LatexSymbol) {
    const editor = project.activeEditor();
    if (!editor?.dom.isConnected || editor.state.readOnly) {
      project.setStatus("Open a source file you can edit to insert symbols.");
      return;
    }
    insertLatexSymbol(symbol)(editor);
    if (symbol.package) addLatexPackage(symbol.package)(editor);
    editor.focus();
  }

  return (
    <div class="flex h-full min-h-0 flex-col gap-3 p-3">
      <Field class="grid gap-1">
        <FieldLabel>Search symbols</FieldLabel>
        <Input
          value={query()}
          onValueChange={setQuery}
          placeholder="alpha, sum, arrow…"
        />
      </Field>
      <ul
        class="grid min-h-0 grid-cols-1 content-start gap-1 overflow-y-auto"
        aria-label="Matching symbols"
      >
        <For
          each={matches()}
          fallback={
            <li class="text-muted-foreground text-sm">No matching symbols.</li>
          }
        >
          {(symbol) => (
            <li>
              <Button
                variant="ghost"
                class="flex w-full items-center justify-between gap-2 text-left"
                onClick={() => insert(symbol)}
              >
                <span class="truncate">{symbol.name}</span>
                <code class="text-muted-foreground text-xs">
                  {symbol.command}
                </code>
              </Button>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}
