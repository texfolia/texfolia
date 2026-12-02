import { IconTrash } from "@tabler/icons-react";
import type { FileDiagnostic } from "@texfolia/latex";
import { unknownCitationKey, unusedImagePath } from "@texfolia/latex-analysis";
import { type ReactNode, useState } from "react";

import { Button } from "#/components/ui/button";

export type ProblemsPanelProps = {
  /** Problems across the project, such as from analysis, lint and compiles. */
  problems: readonly FileDiagnostic[];
  /** Opens a file at a 1-based line. */
  onReveal: (path: string, line: number) => void;
  /** Offered for citation keys no bibliography defines. */
  onAddReference?: (key: string) => void;
  /** Offered for images no document includes. Rejecting shows its message. */
  onDeleteUnusedImage?: (path: string) => Promise<void>;
  /** More actions after a problem, such as asking an assistant to fix it. */
  actions?: (problem: FileDiagnostic) => ReactNode;
};

/** A LaTeX project's problems, each opening its source. */
export function ProblemsPanel({
  problems,
  onReveal,
  onAddReference,
  onDeleteUnusedImage,
  actions,
}: ProblemsPanelProps) {
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  return (
    <section
      aria-label="LaTeX problems"
      className="h-full overflow-auto p-3 text-sm"
    >
      {deleteError && (
        <p role="alert" className="text-destructive pb-2 text-xs">
          {deleteError}
        </p>
      )}
      {problems.length ? (
        <ul className="flex flex-col gap-1">
          {problems.map((problem, index) => {
            const citationKey = unknownCitationKey(problem);
            const imagePath = unusedImagePath(problem);
            return (
              <li
                key={`${problem.path}:${problem.line}:${index}`}
                className="flex items-start gap-1"
              >
                <Button
                  variant="ghost"
                  className="h-auto min-w-0 flex-1 justify-start gap-3 text-left whitespace-normal"
                  onClick={() => onReveal(problem.path, problem.line)}
                >
                  <span
                    className={
                      problem.severity === "error"
                        ? "text-destructive"
                        : "text-muted-foreground"
                    }
                  >
                    {imagePath ?? `${problem.path}:${problem.line}`}
                  </span>
                  {problem.message}
                </Button>
                {actions?.(problem)}
                {citationKey !== undefined && onAddReference && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0"
                    onClick={() => onAddReference(citationKey)}
                  >
                    Add reference
                  </Button>
                )}
                {imagePath !== undefined && onDeleteUnusedImage && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive shrink-0"
                    disabled={deletingPath === imagePath}
                    aria-label={`Delete unused image ${imagePath}`}
                    onClick={() => {
                      const assetPath = imagePath;
                      setDeleteError("");
                      setDeletingPath(assetPath);
                      onDeleteUnusedImage(assetPath)
                        .catch((error: unknown) =>
                          setDeleteError(
                            error instanceof Error
                              ? error.message
                              : `Could not delete ${assetPath}. Try again.`,
                          ),
                        )
                        .finally(() =>
                          setDeletingPath((current) =>
                            current === assetPath ? null : current,
                          ),
                        );
                    }}
                  >
                    <IconTrash />
                    {deletingPath === imagePath ? "Deleting…" : "Delete"}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground">No problems.</p>
      )}
    </section>
  );
}
