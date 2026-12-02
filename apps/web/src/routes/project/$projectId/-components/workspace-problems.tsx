import { IconSparkles } from "@tabler/icons-react";

import { ProblemsPanel } from "#/components/texfolia/problems-panel";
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
  return (
    <ProblemsPanel
      problems={allProblems}
      onReveal={reveal}
      onAddReference={canWrite ? addReference : undefined}
      onDeleteUnusedImage={canWrite ? deleteNode : undefined}
      actions={(problem) =>
        canWrite &&
        (problem.severity === "error" || problem.severity === "warning") && (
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
        )
      }
    />
  );
}
