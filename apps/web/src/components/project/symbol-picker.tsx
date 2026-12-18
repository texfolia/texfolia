import type { EditorView } from "@codemirror/view";
import { Omega } from "@lucide/solid";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { ToolbarButton } from "@ui-sdk/solid/toolbar";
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

export function SymbolPicker(props: {
  disabled: boolean;
  editor: () => EditorView | undefined;
}) {
  const [symbolsOpen, setSymbolsOpen] = createSignal(false);
  const [symbolQuery, setSymbolQuery] = createSignal("");
  const matchingSymbols = createMemo(() =>
    searchLatexSymbols(symbolQuery()).slice(0, 48),
  );

  function insertSymbol(symbol: LatexSymbol) {
    const editor = props.editor();
    if (!editor || editor.state.readOnly) return;
    insertLatexSymbol(symbol)(editor);
    if (symbol.package) addLatexPackage(symbol.package)(editor);
    setSymbolsOpen(false);
    editor.focus();
  }

  return (
    <Dialog open={symbolsOpen()} onOpenChange={(next) => setSymbolsOpen(next)}>
      <ToolbarButton
        render={(trigger) => <DialogTrigger {...trigger} />}
        title="Symbols"
        aria-label="Symbols"
        disabled={props.disabled}
      >
        <Omega aria-hidden="true" />
        <span>Symbols</span>
      </ToolbarButton>
      <DialogBackdrop />
      <DialogContent>
        <DialogTitle class="text-xl font-semibold">
          Insert LaTeX symbol
        </DialogTitle>
        <Field class="mt-3 grid gap-1">
          <FieldLabel>Search symbols</FieldLabel>
          <Input
            value={symbolQuery()}
            onInput={(event) => setSymbolQuery(event.currentTarget.value)}
            placeholder="alpha, sum, arrow…"
          />
        </Field>
        <ul
          class="mt-3 grid max-h-64 grid-cols-2 gap-2 overflow-auto text-sm sm:grid-cols-3"
          aria-label="Matching symbols"
        >
          <For
            each={matchingSymbols()}
            fallback={<li class="col-span-full">No matching symbols.</li>}
          >
            {(symbol) => (
              <li>
                <Button
                  variant="outline"
                  class="flex w-full items-center justify-between gap-2 text-left"
                  onClick={() => insertSymbol(symbol)}
                >
                  <span class="truncate">{symbol.name}</span>
                  <code class="text-xs">{symbol.command}</code>
                </Button>
              </li>
            )}
          </For>
        </ul>
        <DialogClose class="mt-4">Close</DialogClose>
      </DialogContent>
    </Dialog>
  );
}
