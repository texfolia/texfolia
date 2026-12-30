import { useSelector } from "@tanstack/react-store";
import { ChevronRight } from "lucide-react";

import { Badge } from "#components/ui/badge.tsx";
import {
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
} from "#components/ui/tree.tsx";
import type { OutlineEntry } from "#lib/editor/latex/analysis/outline.ts";
import { useProject, useWorkspace } from "#lib/projects/workspace-context.ts";

import treeStyles from "#components/ui/tree.module.css";

export function ProjectOutlinePanel() {
  const workspace = useWorkspace();
  const nodes = useProject((project) => project.nodes);
  const outline = useSelector(workspace.analysis, ({ outline }) => outline);
  const loading = useSelector(workspace.texts, (texts) =>
    nodes.some(({ id, path }) => path.endsWith(".tex") && !texts[id]),
  );

  return (
    <div className="bg-background flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {outline.length === 0 ? (
          <p className="text-muted-foreground p-2 text-xs">
            {loading ? "Loading…" : "No headings"}
          </p>
        ) : (
          <Tree aria-label="Outline">
            <OutlineItems entries={outline} />
          </Tree>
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
      <TreeItem key={id} value={id} branch={hasChildren}>
        <TreeItemLabel onClick={() => workspace.revealSource(path, line)}>
          {hasChildren && (
            <TreeItemIndicator>
              <ChevronRight aria-hidden="true" />
            </TreeItemIndicator>
          )}
          <span className={treeStyles.label}>{title}</span>
          <Badge variant="secondary">L{line}</Badge>
        </TreeItemLabel>
        {hasChildren && (
          <TreeGroup>
            <OutlineItems entries={children} />
          </TreeGroup>
        )}
      </TreeItem>
    );
  });
}
