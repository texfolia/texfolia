import { useSelector } from "@tanstack/react-store";
import { ChevronRight } from "lucide-react";

import { Badge } from "#lib/components/ui/badge.tsx";
import * as Tree from "#lib/components/ui/tree.tsx";
import type { OutlineEntry } from "#lib/editor/latex/analysis/outline.ts";
import { useProject, useWorkspace } from "#lib/projects/workspace-context.ts";

import treeStyles from "#lib/components/ui/tree.module.css";
import styles from "./project-panels.module.css";

export function ProjectOutlinePanel() {
  const workspace = useWorkspace();
  const nodes = useProject((project) => project.nodes);
  const outline = useSelector(workspace.analysis, ({ outline }) => outline);
  const loading = useSelector(workspace.texts, (texts) =>
    nodes.some(({ id, path }) => path.endsWith(".tex") && !texts[id]),
  );

  return (
    <div className={styles.panel}>
      <div className={styles.panelHeader}>
        <span className={styles.panelTitle}>Outline</span>
      </div>
      <div className={styles.panelScroll}>
        {outline.length === 0 ? (
          <p className={styles.muted}>
            {loading ? "Loading outline…" : "No headings found."}
          </p>
        ) : (
          <Tree.Root aria-label="Outline">
            <OutlineItems entries={outline} />
          </Tree.Root>
        )}
      </div>
    </div>
  );
}

function OutlineItems({ entries }: { entries: OutlineEntry[] }) {
  const workspace = useWorkspace();
  return entries.map(({ path, line, title, children }) => {
    const id = `${path}:${line}:${title}`;
    const hasChildren = children.length > 0;
    return (
      <Tree.Item key={id} value={id} branch={hasChildren}>
        <Tree.Label onClick={() => workspace.revealSource(path, line)}>
          {hasChildren && (
            <Tree.Indicator>
              <ChevronRight aria-hidden="true" />
            </Tree.Indicator>
          )}
          <span className={treeStyles.label}>{title}</span>
          <Badge variant="secondary" size="sm">
            L{line}
          </Badge>
        </Tree.Label>
        {hasChildren && (
          <Tree.Group>
            <OutlineItems entries={children} />
          </Tree.Group>
        )}
      </Tree.Item>
    );
  });
}
