import { IconSparkles, IconTrash } from "@tabler/icons-react";
import type { FileDiagnostic } from "@texfolia/latex";
import { unknownCitationKey, unusedImagePath } from "@texfolia/latex-analysis";
import { useState } from "react";

import { Diagnostics } from "#/components/editor/diagnostics";
import { Button } from "#/components/ui/button";
import { problemPrompt } from "#/lib/ai/editor";
import {
  useWorkspace,
  useWorkspaceActions,
} from "#/providers/workspace-provider";

export function WorkspaceProblems() {
  const { reveal, addReference, askAi, deleteNode } = useWorkspaceActions();
  const canWrite = useWorkspace((state) => state.canWrite);
  const allProblems = useWorkspace((state) => state.allProblems);
  const [deletingPath, setDeletingPath] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");

  function deleteImage(path: string) {
    setDeleteError("");
    setDeletingPath(path);
    deleteNode(path)
      .catch((error: unknown) =>
        setDeleteError(
          error instanceof Error
            ? error.message
            : `Could not delete ${path}. Try again.`,
        ),
      )
      .finally(() =>
        setDeletingPath((current) => (current === path ? null : current)),
      );
  }

  function actions(problem: FileDiagnostic) {
    if (!canWrite) return null;
    const citationKey = unknownCitationKey(problem);
    const imagePath = unusedImagePath(problem);
    return (
      <>
        {(problem.severity === "error" || problem.severity === "warning") && (
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            aria-label={`Fix with AI: ${problem.message}`}
            onClick={() => askAi(problemPrompt(problem))}
          >
            <IconSparkles />
            Fix with AI
          </Button>
        )}
        {citationKey !== undefined && (
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0"
            onClick={() => addReference(citationKey)}
          >
            Add reference
          </Button>
        )}
        {imagePath !== undefined && (
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive shrink-0"
            disabled={deletingPath === imagePath}
            aria-label={`Delete unused image ${imagePath}`}
            onClick={() => deleteImage(imagePath)}
          >
            <IconTrash />
            {deletingPath === imagePath ? "Deleting…" : "Delete"}
          </Button>
        )}
      </>
    );
  }

  return (
    <>
      {deleteError && (
        <p role="alert" className="text-destructive px-3 pt-2 text-xs">
          {deleteError}
        </p>
      )}
      <Diagnostics
        aria-label="LaTeX problems"
        diagnostics={allProblems}
        onSelect={(problem) => reveal(problem.path, problem.line)}
        location={(problem) =>
          unusedImagePath(problem) ?? `${problem.path}:${problem.line}`
        }
        actions={actions}
      />
    </>
  );
}
