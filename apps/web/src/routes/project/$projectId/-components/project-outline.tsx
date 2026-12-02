import { projectOutline } from "@texfolia/latex-analysis";
import { useMemo } from "react";

import { Outline } from "#/components/editor/outline";
import {
  useWorkspace,
  useWorkspaceActions,
} from "#/providers/workspace-provider";
import { useDraftSources } from "#/routes/project/$projectId/-hooks/use-draft-sources";

export function ProjectOutline({ open }: { open: boolean }) {
  const { drafts, reveal } = useWorkspaceActions();
  const { paths, main } = useWorkspace(({ paths, main }) => ({ paths, main }));
  const sources = useDraftSources(drafts, paths, open);
  const mainPath = main?.path;
  const entries = useMemo(
    () =>
      projectOutline(
        new Map(sources.map(({ path, text }) => [path, text])),
        mainPath,
      ),
    [sources, mainPath],
  );
  return (
    <Outline
      aria-label="Document outline"
      items={entries}
      description={(entry) => `${entry.path}:${entry.line}`}
      onSelect={(entry) => reveal(entry.path, entry.line)}
      empty="Section headings from your main document and included files appear here."
    />
  );
}
