import { useQuery } from "@tanstack/react-query";
import { Check, X } from "lucide-react";

import { Button } from "#lib/components/ui/button.tsx";
import { approvalChange } from "#lib/projects/agent-approval.ts";
import { readProjectSources } from "#lib/projects/files.functions.ts";
import { useProject, useWorkspace } from "#lib/projects/workspace-context.ts";

import styles from "./agent-panel.module.css";

/** Shows exactly what a paused tool call will do, and asks whether it may. */
export function AgentApproval({
  toolName,
  input,
  disabled,
  onDecide,
}: {
  toolName: string;
  input: unknown;
  disabled: boolean;
  onDecide: (approved: boolean) => void;
}) {
  const { projectId } = useWorkspace();
  const proposed = approvalChange(toolName, input);
  const replacedId = useProject(({ nodes }) =>
    proposed.revision
      ? nodes.find(
          ({ path, kind }) => kind === "text" && path === proposed.path,
        )?.id
      : undefined,
  );
  const current = useQuery({
    queryKey: ["project", projectId, "source", replacedId],
    queryFn: ({ signal }) =>
      readProjectSources({
        data: { projectId, nodeIds: replacedId ? [replacedId] : [] },
        signal,
      }),
    select: ([source]) => source,
    enabled: Boolean(replacedId),
    // An older copy could wrongly say that the file has changed.
    staleTime: 0,
    gcTime: 0,
  });

  const change = approvalChange(toolName, input, current.data?.text);
  const isOutdated = current.data && current.data.revision !== change.revision;
  const action = toolName.replaceAll("_", " ");

  return (
    <section className={styles.approval} aria-label={`Approve ${action}`}>
      <header className={styles.approvalHeader}>
        <span className={styles.approvalTitle}>
          <span className="capitalize">{action}</span>
          {change.path && <code>{change.path}</code>}
        </span>
        <div className={styles.approvalActions}>
          <Button
            type="button"
            size="xs"
            disabled={disabled || current.isLoading}
            onClick={() => onDecide(true)}
          >
            <Check aria-hidden="true" />
            <span>Approve</span>
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={disabled}
            onClick={() => onDecide(false)}
          >
            <X aria-hidden="true" />
            <span>Reject</span>
          </Button>
        </div>
      </header>

      {isOutdated && (
        <p className={styles.approvalNote}>
          This file changed after the agent read it, so the replacement will be
          refused.
        </p>
      )}

      {!current.isLoading &&
        change.passages.map((passage, index) => (
          <pre key={index} className={styles.approvalDiff}>
            {passage.map(({ added, removed, value }, index) => (
              <span
                key={index}
                data-change={added ? "added" : removed ? "removed" : undefined}
              >
                {added && <span className="sr-only">Added:</span>}
                {removed && <span className="sr-only">Removed:</span>}
                {value}
              </span>
            ))}
          </pre>
        ))}

      {change.details.length > 0 && (
        <dl className={styles.approvalDetails}>
          {change.details.map(([name, value]) => (
            <div key={name} className="contents">
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
