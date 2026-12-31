import { File02Icon } from "@hugeicons/core-free-icons";
import {
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { cn } from "cn";
import { useMemo, useState } from "react";

import { Loading } from "#components/loading.tsx";
import { OptionSelect } from "#components/option-select.tsx";
import { Badge } from "#components/ui/badge.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty.tsx";
import { Icon } from "#components/ui/icon.tsx";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "#components/ui/segmented-control.tsx";
import { FileIcon } from "#components/ui/tree.tsx";
import { readProjectSources } from "#lib/projects/files.functions.ts";
import { useProjectRoom } from "#lib/projects/project-room.ts";
import { mainNodeOf, pdfPathOf } from "#lib/projects/workspace-state.ts";
import {
  type ProjectWorkspace,
  projectWorkspaceQuery,
} from "#lib/projects/workspace.functions.ts";

import { FilePreview } from "./file-preview.tsx";
import { PdfViewer } from "./pdf-viewer.tsx";

/** A project opened from a view-only link, by someone without an account. */
export function GuestProjectView({ projectId }: { projectId: string }) {
  const { data: project } = useSuspenseQuery(projectWorkspaceQuery(projectId));
  const queryClient = useQueryClient();
  const room = useMemo(
    () => ({
      projectId,
      refresh: () =>
        queryClient.invalidateQueries(
          { queryKey: ["project", projectId] },
          { throwOnError: true },
        ),
    }),
    [projectId, queryClient],
  );
  useProjectRoom(room);

  const files = project.nodes.filter(({ kind }) => kind !== "folder");
  const [selectedId, setSelectedId] = useState<string>();
  const active =
    files.find(({ id }) => id === selectedId) ??
    mainNodeOf(project) ??
    files[0];
  const pdfUrl = project.builds.preview?.pdfUrl;
  // Narrow screens show the file or the PDF, wide ones both.
  const [shown, setShown] = useState(pdfUrl ? "pdf" : "file");

  return (
    <div className="bg-background flex h-dvh min-h-0 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 border-b px-4">
        <h1 className="truncate text-sm font-semibold">
          {project.projectName}
        </h1>
        <Badge variant="secondary" className="shrink-0">
          View-only access
        </Badge>
        <Button
          variant="outline"
          size="sm"
          className="ms-auto shrink-0"
          render={<a href={`/api/export/${projectId}`} download />}
        >
          Download ZIP
        </Button>
      </header>

      <div className="bg-sidebar flex items-center gap-2 border-b p-2 lg:hidden">
        <SegmentedControl
          size="sm"
          aria-label="Show"
          value={shown}
          onValueChange={(next) => next && setShown(next)}
        >
          <SegmentedControlItem value="file">File</SegmentedControlItem>
          <SegmentedControlItem value="pdf">PDF</SegmentedControlItem>
        </SegmentedControl>
        {active && (
          <OptionSelect
            aria-label="File"
            className="min-w-0 flex-1"
            options={files.map(({ id, path }) => ({ value: id, label: path }))}
            value={active.id}
            onValueChange={(id) => {
              setSelectedId(id);
              setShown("file");
            }}
          />
        )}
      </div>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[13rem_minmax(0,1fr)_minmax(0,1fr)]">
        <nav
          aria-label="Project files"
          className="bg-sidebar flex flex-col gap-1 overflow-y-auto overscroll-none border-e p-3 max-lg:hidden"
        >
          {files.map(({ id, path }) => (
            <Button
              key={id}
              type="button"
              variant={active?.id === id ? "secondary" : "ghost"}
              className="justify-start text-start"
              onClick={() => setSelectedId(id)}
            >
              <FileIcon name={path} />
              <span className="min-w-0 flex-1 truncate">{path}</span>
            </Button>
          ))}
        </nav>

        <section
          aria-label="File preview"
          className={cn("min-h-0 min-w-0", shown === "pdf" && "max-lg:hidden")}
        >
          {active ? (
            <GuestFile key={active.id} projectId={projectId} node={active} />
          ) : (
            <p className="text-muted-foreground p-2 text-xs">
              No files in this project.
            </p>
          )}
        </section>

        <section
          aria-label="PDF"
          className={cn(
            "min-h-0 min-w-0 lg:border-s",
            shown === "file" && "max-lg:hidden",
          )}
        >
          {pdfUrl ? (
            <PdfViewer
              url={pdfUrl}
              downloadName={pdfPathOf(project).split("/").at(-1)!}
            />
          ) : (
            <Empty className="h-full rounded-none border-0">
              <EmptyMedia variant="icon">
                <Icon icon={File02Icon} />
              </EmptyMedia>
              <EmptyHeader>
                <EmptyTitle>
                  <h3>No PDF yet</h3>
                </EmptyTitle>
                <EmptyDescription>
                  It appears here when someone compiles the project.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </section>
      </div>
    </div>
  );
}

function GuestFile({
  projectId,
  node: { id, kind, path, objectKey, draft },
}: {
  projectId: string;
  node: ProjectWorkspace["nodes"][number];
}) {
  const isText = kind === "text";
  const { data: text, isError } = useQuery({
    queryKey: ["project", projectId, "source", id],
    queryFn: ({ signal }) =>
      readProjectSources({ data: { projectId, nodeIds: [id] }, signal }),
    select: ([source]) => source?.text ?? "",
    enabled: isText,
    // The room reports that a draft started, not what is typed in it.
    refetchInterval: draft && 5000,
  });
  if (isError)
    return (
      <p className="text-muted-foreground p-2 text-xs" role="alert">
        Could not load this file.
      </p>
    );
  if (isText && text === undefined) return <Loading />;
  return (
    <FilePreview
      path={path}
      content={text}
      // A page shows an image it has without asking for it again.
      url={`/api/sources/${projectId}/${id}?${objectKey}`}
    />
  );
}
