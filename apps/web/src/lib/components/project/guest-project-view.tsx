import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Badge } from "#lib/components/ui/badge.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import { readProjectSources } from "#lib/projects/files.functions.ts";
import { mainNodeOf } from "#lib/projects/workspace-state.ts";
import { projectWorkspaceQuery } from "#lib/projects/workspace.functions.ts";

import styles from "./project-panels.module.css";

/** A project opened from a view-only link, by someone without an account. */
export function GuestProjectView({ projectId }: { projectId: string }) {
  const { data: project } = useSuspenseQuery(projectWorkspaceQuery(projectId));
  const files = project.nodes.filter(({ kind }) => kind !== "folder");
  const [selectedId, setSelectedId] = useState<string>();
  const active =
    files.find(({ id }) => id === selectedId) ??
    mainNodeOf(project) ??
    files[0];

  return (
    <div className={`${styles.panel} h-dvh`} data-density="compact">
      <header className={`${styles.panelHeader} h-11 px-4`}>
        <h1 className="text-sm font-semibold">{project.projectName}</h1>
        <Badge variant="secondary">View-only access</Badge>
        <Button
          variant="outline"
          size="xs"
          className="ms-auto"
          render={<a href={`/api/export/${projectId}`} download />}
        >
          Download ZIP
        </Button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[16rem_minmax(0,1fr)]">
        <nav
          aria-label="Project files"
          className="bg-sidebar flex flex-col gap-1 overflow-y-auto border-e p-3"
        >
          {files.map(({ id, path }) => (
            <Button
              key={id}
              type="button"
              variant={active?.id === id ? "secondary" : "ghost"}
              size="sm"
              className="justify-start"
              onClick={() => setSelectedId(id)}
            >
              <span className={styles.truncate}>{path}</span>
            </Button>
          ))}
        </nav>

        <section
          aria-label="File preview"
          className="min-h-0 overflow-auto p-4"
        >
          {!active ? (
            <p className={styles.muted}>No files in this project.</p>
          ) : active.kind === "text" ? (
            <SourceText projectId={projectId} nodeId={active.id} />
          ) : (
            <Button
              variant="outline"
              size="sm"
              render={
                <a
                  href={`/api/sources/${projectId}/${active.id}`}
                  download={active.name}
                />
              }
            >
              Download file ({active.path})
            </Button>
          )}
        </section>
      </div>
    </div>
  );
}

function SourceText({
  projectId,
  nodeId,
}: {
  projectId: string;
  nodeId: string;
}) {
  const { data: text, isError } = useQuery({
    queryKey: ["project", projectId, "source", nodeId],
    queryFn: ({ signal }) =>
      readProjectSources({ data: { projectId, nodeIds: [nodeId] }, signal }),
    select: ([source]) => source?.text ?? "",
  });
  if (isError)
    return (
      <p className={styles.muted} role="alert">
        Could not load this file.
      </p>
    );
  return <pre className={styles.preLog}>{text ?? "Loading…"}</pre>;
}
