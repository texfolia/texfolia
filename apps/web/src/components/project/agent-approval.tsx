import { Cancel01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { useQuery } from "@tanstack/react-query";

import { Button } from "#components/ui/button.tsx";
import { Icon } from "#components/ui/icon.tsx";
import { approvalChange } from "#lib/projects/agent-approval.ts";
import { readProjectSources } from "#lib/projects/files.functions.ts";
import { useProject, useWorkspace } from "#lib/projects/workspace-context.ts";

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
    <section
      className="bg-card rounded-lg border px-2.5 py-2 text-xs"
      aria-label={`Approve ${action}`}
    >
      <header className="flex items-center justify-between gap-2">
        <span className="[&_code]:text-muted-foreground min-w-0 font-medium wrap-anywhere [&_code]:ms-1.5 [&_code]:font-mono">
          <span className="capitalize">{action}</span>
          {change.path && <code>{change.path}</code>}
        </span>
        <div className="flex shrink-0 gap-1">
          <Button
            type="button"
            size="xs"
            disabled={disabled || current.isLoading}
            onClick={() => onDecide(true)}
          >
            <Icon icon={Tick02Icon} />
            <span>Approve</span>
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            disabled={disabled}
            onClick={() => onDecide(false)}
          >
            <Icon icon={Cancel01Icon} />
            <span>Reject</span>
          </Button>
        </div>
      </header>

      {isOutdated && (
        <p className="text-destructive mt-1.5">
          This file changed after the agent read it, so the replacement will be
          refused.
        </p>
      )}

      {!current.isLoading &&
        change.passages.map((passage, index) => (
          <pre
            key={index}
            className="bg-background **:data-[change=added]:bg-success/18 **:data-[change=removed]:bg-destructive/18 mt-2 max-h-64 overflow-auto overscroll-none rounded-md border px-2 py-1.5 font-mono leading-normal wrap-anywhere whitespace-pre-wrap **:data-[change=removed]:line-through [&>[data-change=removed]:first-child:has(+[data-change=added]:last-child)]:block"
          >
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
        <dl className="[&_dt]:text-muted-foreground mt-1.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 [&_dd]:wrap-anywhere [&_dd]:whitespace-pre-wrap">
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
