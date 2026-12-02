import { type OutlineEntry, projectOutline } from "@texfolia/latex-analysis";
import { useMemo } from "react";

import { Button } from "#/components/ui/button";

export type DocumentOutlineProps = {
  /** Each source file's text, by project path. */
  sources: ReadonlyMap<string, string>;
  /** The main file. Its `\input` and `\include` files follow in order. */
  mainPath: string | undefined;
  /** Opens a file at a 1-based line. */
  onReveal: (path: string, line: number) => void;
};

/** The sections of a LaTeX document, across the files it includes. */
export function DocumentOutline({
  sources,
  mainPath,
  onReveal,
}: DocumentOutlineProps) {
  const entries = useMemo(
    () => projectOutline(sources, mainPath),
    [sources, mainPath],
  );
  function branch(items: OutlineEntry[]) {
    return (
      <ul className="flex flex-col gap-0.5">
        {items.map((entry, index) => (
          <li key={`${entry.path}:${entry.line}:${index}`}>
            <Button
              variant="ghost"
              size="sm"
              className="h-auto min-h-8 w-full justify-start py-1.5 text-left whitespace-normal"
              title={`${entry.path}:${entry.line}`}
              onClick={() => onReveal(entry.path, entry.line)}
            >
              {entry.title}
            </Button>
            {!!entry.children.length && (
              <div className="ml-3 border-l pl-1">{branch(entry.children)}</div>
            )}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <nav aria-label="Document outline" className="p-2">
      {entries.length ? (
        branch(entries)
      ) : (
        <p className="text-muted-foreground p-2 text-xs">
          Section headings from your main document and included files appear
          here.
        </p>
      )}
    </nav>
  );
}
