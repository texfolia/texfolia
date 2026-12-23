import { useSelector } from "@tanstack/react-store";
import { Search } from "lucide-react";
import { type FormEvent, useDeferredValue, useMemo, useState } from "react";

import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import { Checkbox } from "#lib/components/ui/checkbox.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { useProject, useWorkspace } from "#lib/projects/workspace-context.ts";
import type { ProjectWorkspace } from "#lib/projects/workspace.functions.ts";

import styles from "./project-panels.module.css";

const maxMatchesPerFile = 100;

const textFiles = ({ nodes }: ProjectWorkspace) =>
  nodes.filter(({ kind }) => kind === "text");

export function ProjectSearchPanel() {
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [regex, setRegex] = useState(false);
  const [pattern, setPattern] = useState<RegExp | null>(null);
  const [error, setError] = useState("");

  function search(event: FormEvent) {
    event.preventDefault();
    const source = query.trim();
    setError("");
    setPattern(null);
    if (!source) return;
    try {
      setPattern(
        new RegExp(
          regex ? source : source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
          caseSensitive ? "" : "i",
        ),
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Invalid search pattern.",
      );
    }
  }

  return (
    <section aria-label="Search project files" className={styles.panel}>
      <div className={styles.panelBody}>
        <form className={styles.stack} onSubmit={search}>
          <Input
            size="sm"
            type="search"
            required
            clearable
            value={query}
            onValueChange={setQuery}
            aria-label="Search query"
            placeholder="Search in project…"
            leading={<Search aria-hidden="true" />}
          />
          <div className={styles.inlineRow}>
            <label className={styles.checkLabel}>
              <Checkbox
                checked={caseSensitive}
                onCheckedChange={(checked) =>
                  setCaseSensitive(checked === true)
                }
                aria-label="Case sensitive"
              />
              <span>Case sensitive</span>
            </label>
            <label className={styles.checkLabel}>
              <Checkbox
                checked={regex}
                onCheckedChange={(checked) => setRegex(checked === true)}
                aria-label="Regular expression"
              />
              <span>Regex</span>
            </label>
          </div>
          <Button
            type="submit"
            size="sm"
            variant="outline"
            className={styles.fullWidth}
          >
            Search
          </Button>
        </form>
        <Alert.Notice variant="error">{error}</Alert.Notice>
      </div>
      <div className={styles.panelScroll}>
        {pattern && <SearchResults pattern={pattern} />}
      </div>
    </section>
  );
}

/** Follows the text as it changes, after more urgent work such as typing. */
function SearchResults({ pattern }: { pattern: RegExp }) {
  const workspace = useWorkspace();
  const files = useProject(textFiles);
  const texts = useDeferredValue(useSelector(workspace.texts));

  const results = useMemo(
    () =>
      files.flatMap(({ id, path }) => {
        const lines = (texts[id]?.text ?? "").split("\n");
        const matches = lines
          .flatMap((line, index) =>
            pattern.test(line) ? [{ line: index + 1, text: line.trim() }] : [],
          )
          .slice(0, maxMatchesPerFile);
        return matches.length ? [{ path, matches }] : [];
      }),
    [files, texts, pattern],
  );

  if (results.length === 0) {
    const loading = files.some(({ id }) => !texts[id]);
    return (
      <p className={styles.muted}>{loading ? "Searching…" : "No matches."}</p>
    );
  }
  return (
    <ul aria-label="Search results" className={styles.stackTight}>
      {results.map(({ path, matches }) => (
        <li key={path} className={styles.stackTight}>
          <div className={styles.groupHeading}>
            {path} ({matches.length})
          </div>
          {matches.map(({ line, text }) => (
            <button
              key={line}
              type="button"
              className={styles.rowCard}
              onClick={() => workspace.revealSource(path, line)}
            >
              <span className={styles.tabular}>{line}:</span> {text}
            </button>
          ))}
        </li>
      ))}
    </ul>
  );
}
