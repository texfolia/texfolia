import { useSelector } from "@tanstack/react-store";
import { Search } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";

import * as Alert from "#lib/components/ui/alert.tsx";
import { Checkbox } from "#lib/components/ui/checkbox.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import {
  type MatchingLine,
  matchingLines,
  searchPattern,
} from "#lib/projects/text-search.ts";
import { useProject, useWorkspace } from "#lib/projects/workspace-context.ts";
import type { ProjectWorkspace } from "#lib/projects/workspace.functions.ts";

import styles from "./project-panels.module.css";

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
    <section aria-label="Search project files" className={styles.panel}>
      <div className={styles.panelBody}>
        <div className={styles.stack}>
          <Input
            size="sm"
            type="search"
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
        </div>
        <Alert.Notice variant="error">{error}</Alert.Notice>
      </div>
      <div className={styles.panelScroll}>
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
      <p className={styles.muted}>{loading ? "Searching…" : "No matches."}</p>
    );
  }
  return (
    <ul aria-label="Search results" className={styles.stackTight}>
      {results.map(({ path, lines }) => (
        <li key={path} className={styles.stackTight}>
          <div className={styles.groupHeading}>
            {path} ({lines.length})
          </div>
          {lines.slice(0, maxLinesPerFile).map(({ line, parts }) => (
            <button
              key={line}
              type="button"
              className={styles.rowCard}
              onClick={() => workspace.revealSource(path, line)}
            >
              <span className={styles.tabular}>{line}:</span>{" "}
              <Highlighted parts={parts} />
            </button>
          ))}
          {lines.length > maxLinesPerFile && (
            <p className={styles.muted}>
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
      <mark key={index} className={styles.match}>
        {part}
      </mark>
    ) : (
      part
    ),
  );
}
