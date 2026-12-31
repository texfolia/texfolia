import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  SearchQuery,
  selectMatches,
  setSearchQuery,
} from "@codemirror/search";
import {
  type EditorView,
  type Panel,
  runScopeHandlers,
} from "@codemirror/view";
import {
  ArrowDown02Icon,
  ArrowUp02Icon,
  Cancel01Icon,
} from "@hugeicons/core-free-icons";
import type { KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { Button } from "#components/ui/button.tsx";
import { Icon } from "#components/ui/icon.tsx";
import { Input } from "#components/ui/input.tsx";

const flags = [
  { key: "caseSensitive", label: "Match case" },
  { key: "regexp", label: "Regular expression" },
  { key: "wholeWord", label: "Whole word" },
] as const;

function SearchPanel({
  view,
  query,
  readOnly,
}: {
  view: EditorView;
  query: SearchQuery;
  readOnly: boolean;
}) {
  function commit(changes: Partial<SearchQuery>) {
    const next = new SearchQuery({ ...query, ...changes });
    if (!next.eq(query)) view.dispatch({ effects: setSearchQuery.of(next) });
  }

  const onEnter =
    (run: (event: KeyboardEvent) => void) => (event: KeyboardEvent) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      run(event);
    };

  return (
    <div
      role="search"
      aria-label="Find in file"
      className="flex flex-col gap-2 p-2"
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <Input
          name="search"
          // CodeMirror focuses the field marked with this.
          {...{ "main-field": "true" }}
          aria-label="Find"
          aria-invalid={query.search.length > 0 && !query.valid}
          placeholder="Find"
          className="min-w-28 flex-1"
          value={query.search}
          onKeyDown={onEnter(({ shiftKey }) =>
            (shiftKey ? findPrevious : findNext)(view),
          )}
          onValueChange={(search) => commit({ search })}
        />
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Previous match"
          onClick={() => findPrevious(view)}
        >
          <Icon icon={ArrowUp02Icon} />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Next match"
          onClick={() => findNext(view)}
        >
          <Icon icon={ArrowDown02Icon} />
        </Button>
        <Button variant="ghost" onClick={() => selectMatches(view)}>
          Select all
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Close find"
          onClick={() => closeSearchPanel(view)}
        >
          <Icon icon={Cancel01Icon} />
        </Button>
      </div>
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-1.5">
          <Input
            name="replace"
            aria-label="Replace"
            placeholder="Replace"
            className="min-w-28 flex-1"
            value={query.replace}
            onKeyDown={onEnter(() => replaceNext(view))}
            onValueChange={(replace) => commit({ replace })}
          />
          <Button variant="outline" onClick={() => replaceNext(view)}>
            Replace
          </Button>
          <Button variant="outline" onClick={() => replaceAll(view)}>
            Replace all
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {flags.map(({ key, label }) => (
          <Button
            key={key}
            variant={query[key] ? "secondary" : "ghost"}
            size="xs"
            aria-pressed={query[key]}
            onClick={() => commit({ [key]: !query[key] })}
          >
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function createSourceSearchPanel(view: EditorView): Panel {
  const dom = document.createElement("div");
  dom.addEventListener("keydown", (event) => {
    if (
      !event.defaultPrevented &&
      runScopeHandlers(view, event, "search-panel")
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  const root = createRoot(dom);
  let query = getSearchQuery(view.state);
  let { readOnly } = view.state;
  const render = () =>
    root.render(<SearchPanel view={view} query={query} readOnly={readOnly} />);

  return {
    dom,
    update({ state }) {
      const next = getSearchQuery(state);
      if (next === query && state.readOnly === readOnly) return;
      query = next;
      readOnly = state.readOnly;
      render();
    },
    mount() {
      flushSync(render);
      dom.querySelector<HTMLInputElement>("[main-field]")?.select();
    },
    // React may be rendering when the editor removes the panel.
    destroy: () => queueMicrotask(() => root.unmount()),
  };
}
