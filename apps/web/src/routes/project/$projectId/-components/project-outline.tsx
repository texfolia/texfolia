import { useMemo } from "react";

import { DocumentOutline } from "#/components/texfolia/document-outline";
import {
  useWorkspace,
  useWorkspaceActions,
} from "#/providers/workspace-provider";
import { useDraftSources } from "#/routes/project/$projectId/-hooks/use-draft-sources";

export function ProjectOutline({ open }: { open: boolean }) {
  const { drafts, reveal } = useWorkspaceActions();
  const { paths, main } = useWorkspace(({ paths, main }) => ({ paths, main }));
  const sources = useDraftSources(drafts, paths, open);
  const texts = useMemo(
    () => new Map(sources.map(({ path, text }) => [path, text])),
    [sources],
  );
  return (
    <DocumentOutline sources={texts} mainPath={main?.path} onReveal={reveal} />
  );
}
