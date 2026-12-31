import { FileDiffIcon } from "@hugeicons/core-free-icons";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { Loading } from "#components/loading.tsx";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "#components/ui/empty.tsx";
import { Icon } from "#components/ui/icon.tsx";
import { type FileChanges, readPatch } from "#lib/projects/diff-lines.ts";
import { gitDiffQuery } from "#lib/projects/git.functions.ts";
import { useWorkspace } from "#lib/projects/workspace-context.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

/** What changed since the last commit in one file, or in all without a `path`. */
export function DiffPanel({ path }: { path: string }) {
  const { projectId } = useWorkspace();
  const { data, error } = useQuery(gitDiffQuery(projectId, path || undefined));
  const files = useMemo(() => (data ? readPatch(data) : []), [data]);

  if (error)
    return (
      <p className="text-destructive p-3 text-sm" role="alert">
        {requestErrorMessage(error, "Could not load the changes.")}
      </p>
    );
  if (data === undefined) return <Loading className="p-3 text-sm" />;
  if (files.length === 0)
    return (
      <Empty className="h-full">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Icon icon={FileDiffIcon} />
          </EmptyMedia>
          <EmptyTitle>
            <h3>No changes</h3>
          </EmptyTitle>
        </EmptyHeader>
      </Empty>
    );
  return (
    <div className="bg-background h-full overflow-auto overscroll-none text-[0.8125rem]">
      {files.map((file) => (
        <FileSection key={file.path} file={file} />
      ))}
    </div>
  );
}

function FileSection({ file }: { file: FileChanges }) {
  const workspace = useWorkspace();
  const { path, added, removed, lines } = file;
  return (
    <section aria-label={path}>
      <header className="bg-background sticky top-0 z-1 flex h-8 items-center gap-2 border-b px-3 text-xs tabular-nums">
        <button
          type="button"
          className="min-w-0 truncate hover:underline"
          onClick={() => workspace.revealSource(path, 1)}
        >
          {path}
        </button>
        <span className="text-success">+{added}</span>
        <span className="text-destructive">−{removed}</span>
      </header>
      {lines ? (
        <div className="py-1 font-mono leading-relaxed">
          {lines.map((line, index) =>
            line.kind === "gap" ? (
              // Lines never move within one patch.
              <div
                key={index}
                className="bg-muted/50 text-muted-foreground my-1 px-3 py-0.5 text-xs"
              >
                {line.text}
              </div>
            ) : (
              <div
                key={index}
                className="data-[kind=added]:bg-success/14 data-[kind=removed]:bg-destructive/14 flex"
                data-kind={line.kind}
              >
                <span className="text-muted-foreground w-12 shrink-0 pe-3 text-end text-xs leading-[inherit] select-none">
                  {line.before}
                </span>
                <span className="text-muted-foreground w-12 shrink-0 pe-3 text-end text-xs leading-[inherit] select-none">
                  {line.after}
                </span>
                <span className="min-w-0 flex-1 pe-3 wrap-anywhere whitespace-pre-wrap">
                  {line.text || " "}
                </span>
              </div>
            ),
          )}
        </div>
      ) : (
        <p className="text-muted-foreground p-3">Binary file changed.</p>
      )}
    </section>
  );
}
