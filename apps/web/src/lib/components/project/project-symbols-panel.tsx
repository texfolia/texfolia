import { Search } from "lucide-react";
import { useState } from "react";

import { Badge } from "#lib/components/ui/badge.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { searchLatexSymbols } from "#lib/editor/symbols/catalog.ts";
import { useWorkspace } from "#lib/projects/workspace-context.ts";

import styles from "./project-panels.module.css";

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
    <section aria-label="Symbols" className={styles.panel}>
      <div className={styles.panelBody}>
        <Input
          size="sm"
          type="search"
          clearable
          value={query}
          onValueChange={setQuery}
          aria-label="Search symbols"
          placeholder="alpha, sum, arrow…"
          leading={<Search aria-hidden="true" />}
        />
      </div>

      <div className={styles.panelScroll}>
        {matches.length === 0 ? (
          <p className={styles.muted}>No matching symbols.</p>
        ) : (
          <div className={styles.stackTight}>
            {matches.map(({ command, name }) => (
              <button
                key={`${command}:${name}`}
                type="button"
                className={styles.rowButton}
                onClick={() => insert(command)}
              >
                <span className={styles.truncate}>{name}</span>
                <Badge variant="secondary" size="sm">
                  {command}
                </Badge>
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
