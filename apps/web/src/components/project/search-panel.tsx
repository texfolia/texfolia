import { useSelector } from "@tanstack/react-store";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import { Notice } from "#components/message.tsx";
import { SearchInput } from "#components/search-input.tsx";
import { Checkbox } from "#components/ui/checkbox.tsx";
import {
  type MatchingLine,
  matchingLines,
  searchPattern,
} from "#lib/projects/text-search.ts";
import {
  useMissingTexts,
  useProject,
  useWorkspace,
} from "#lib/projects/workspace-context.ts";
import type { ProjectWorkspace } from "#lib/projects/workspace.functions.ts";

const searchDelay = 150;
const maxLinesPerFile = 100;

const textFiles = ({ nodes }: ProjectWorkspace) =>
  nodes.filter(({ kind }) => kind === "text");

export function ProjectSearchPanel() {
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [regex, setRegex] = useState(false);
  const [searched, setSearched] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setSearched(query.trim()), searchDelay);
    return () => clearTimeout(timer);
  }, [query]);

  const { pattern, error } = useMemo(
    () => searchPattern(searched, { regex, caseSensitive }),
    [searched, regex, caseSensitive],
  );

  return (
    <section
      aria-label="Search project files"
      className="bg-background flex h-full min-h-0 flex-col"
    >
      <div className="flex flex-col gap-3 p-3">
        <div className="flex flex-col gap-2">
          <SearchInput
            type="search"
            value={query}
            onValueChange={setQuery}
            aria-label="Search query"
            placeholder="Search"
          />
          <div className="text-muted-foreground flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5">
              <Checkbox
                checked={caseSensitive}
                onCheckedChange={(checked) =>
                  setCaseSensitive(checked === true)
                }
                aria-label="Case sensitive"
              />
              <span>Case sensitive</span>
            </label>
            <label className="inline-flex items-center gap-1.5">
              <Checkbox
                checked={regex}
                onCheckedChange={(checked) => setRegex(checked === true)}
                aria-label="Regular expression"
              />
              <span>Regex</span>
            </label>
          </div>
        </div>
        <Notice variant="error">{error}</Notice>
      </div>
      <div className="min-h-0 flex-1 overflow-auto overscroll-none p-2">
        {searched && pattern && <SearchResults pattern={pattern} />}
      </div>
    </section>
  );
}

/** Follows the text as it changes, after more urgent work such as typing. */
function SearchResults({ pattern }: { pattern: RegExp }) {
  const workspace = useWorkspace();
  const files = useProject(textFiles);
  const texts = useDeferredValue(useSelector(workspace.texts));
  useMissingTexts(files);

  const results = useMemo(
    () =>
      files.flatMap(({ id, path }) => {
        const lines = matchingLines(texts[id]?.text ?? "", pattern);
        return lines.length ? [{ path, lines }] : [];
      }),
    [files, texts, pattern],
  );

  if (results.length === 0) {
    const loading = files.some(({ id }) => !texts[id]);
    return (
      <p className="text-muted-foreground p-2 text-xs">
        {loading ? "Searching…" : "No results"}
      </p>
    );
  }
  return (
    <ul aria-label="Search results" className="flex flex-col gap-1">
      {results.map(({ path, lines }) => (
        <li key={path} className="flex flex-col gap-1">
          <div className="text-muted-foreground truncate px-2 py-1 text-xs font-medium">
            {path} ({lines.length})
          </div>
          {lines.slice(0, maxLinesPerFile).map(({ line, parts }) => (
            <button
              key={line}
              type="button"
              className="hover:bg-accent block w-full truncate rounded-md px-2 py-1 text-start font-mono text-[0.6875rem]"
              onClick={() => workspace.revealSource(path, line)}
            >
              <span className="text-muted-foreground shrink-0 text-[0.6875rem] tabular-nums">
                {line}:
              </span>{" "}
              <Highlighted parts={parts} />
            </button>
          ))}
          {lines.length > maxLinesPerFile && (
            <p className="text-muted-foreground p-2 text-xs">
              Showing the first {maxLinesPerFile} of {lines.length} lines.
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}

function Highlighted({ parts }: Pick<MatchingLine, "parts">) {
  return parts.map((part, index) =>
    index % 2 ? (
      <mark key={index} className="bg-warning/35 rounded-xs text-inherit">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}
