import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  CircleX,
  GripHorizontal,
  Info,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import { useMemo } from "react";

import { Badge } from "#lib/components/ui/badge.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Tabs from "#lib/components/ui/tabs.tsx";
import * as Tooltip from "#lib/components/ui/tooltip.tsx";
import { linesAround } from "#lib/editor/source-annotations.ts";
import { contextAt } from "#lib/projects/agent-context.ts";
import { useShortcuts } from "#lib/projects/commands.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { problemsOf } from "#lib/projects/workspace-state.ts";
import { buildLogQuery } from "#lib/projects/workspace.functions.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

import { ToolMenu } from "./tool-menu.tsx";

import styles from "./project-panels.module.css";

const severities = {
  error: { rank: 0, Icon: CircleX, className: styles.iconError },
  warning: { rank: 1, Icon: TriangleAlert, className: styles.iconWarning },
  info: { rank: 2, Icon: Info, className: styles.iconInfo },
};

export function ProjectBottomPanel() {
  const workspace = useWorkspace();
  const shortcut = useShortcuts();
  const { tab, display } = useWorkspaceState((state) => state.bottom);
  const compact = useWorkspaceState((state) => state.compact);
  const byPath = useWorkspaceState((state) => state.diagnosticsByPath);
  const problems = useMemo(() => problemsOf(byPath), [byPath]);

  return (
    <section
      id="panel-bottom"
      aria-label={display === "moved" ? "Problems and output" : "Bottom panel"}
      className={styles.panel}
    >
      <Tabs.Root
        className="min-h-0 flex-1 gap-0"
        value={tab}
        onValueChange={(next) => {
          if (next === "problems" || next === "output")
            workspace.updateBottom({ tab: next });
        }}
      >
        <div className={styles.panelHeader}>
          <Tabs.List
            variant="underline"
            className="w-fit max-w-full overflow-x-auto"
            aria-label="Problems and output"
          >
            <Tabs.Tab value="problems">
              Problems
              {problems.length > 0 && (
                <Badge variant="secondary" size="sm">
                  {problems.length}
                </Badge>
              )}
            </Tabs.Tab>
            <Tabs.Tab value="output">Output</Tabs.Tab>
          </Tabs.List>
          {display === "open" && !compact && (
            <>
              <div
                className="text-muted-foreground flex h-full flex-1 cursor-grab touch-none items-center justify-center"
                onPointerDown={(event) =>
                  workspace.dragToolPanel(
                    "problems",
                    event.nativeEvent,
                    event.currentTarget,
                  )
                }
              >
                <GripHorizontal className="size-4" aria-hidden="true" />
              </div>
              <ToolMenu id="problems" side="bottom" />
              <Tooltip.Root>
                <Tooltip.Trigger
                  aria-label="Close panel"
                  onClick={() => workspace.toggleBottomPanel()}
                  render={<Button variant="ghost" size="icon-xs" />}
                >
                  <X aria-hidden="true" />
                </Tooltip.Trigger>
                <Tooltip.Content side="top">
                  Close panel ({shortcut("view.toggleBottom")})
                </Tooltip.Content>
              </Tooltip.Root>
            </>
          )}
        </div>
        <Tabs.Panel className={styles.panelScroll} value="problems">
          <Problems problems={problems} />
        </Tabs.Panel>
        <Tabs.Panel className={styles.panelScroll} value="output">
          <CompileLog />
        </Tabs.Panel>
      </Tabs.Root>
    </section>
  );
}

type Problem = ReturnType<typeof problemsOf>[number];

function Problems({ problems }: { problems: Problem[] }) {
  const workspace = useWorkspace();
  const canWrite = useProject((project) => project.canWrite);

  async function fix({ path, from, to, ...problem }: Problem) {
    const node = workspace.project.nodes.find((known) => known.path === path);
    if (!node) return;
    const range = linesAround(await workspace.loadText(node), from, to);
    workspace.askAgent(contextAt(path, range, problem));
  }

  if (problems.length === 0)
    return <p className={styles.muted}>No live problems found.</p>;

  const groups = Map.groupBy(
    problems.toSorted(
      (a, b) =>
        a.path.localeCompare(b.path) ||
        severities[a.severity].rank - severities[b.severity].rank ||
        a.line - b.line,
    ),
    ({ path }) => path,
  );
  return (
    <div className={styles.stack}>
      {[...groups].map(([path, items]) => (
        <div key={path}>
          <div className={styles.groupHeading}>{path}</div>
          <div className={styles.stackTight}>
            {items.map((problem) => {
              const { severity, line, from, to, message } = problem;
              const { Icon, className } = severities[severity];
              return (
                <div
                  key={`${from}:${to}:${message}`}
                  className="flex items-center gap-1"
                >
                  <button
                    type="button"
                    className={styles.rowButton}
                    onClick={() => workspace.revealSource(path, line)}
                  >
                    <Icon className={className} aria-hidden="true" />
                    <span className="sr-only">{severity}:</span>
                    <span className={styles.truncate}>{message}</span>
                    <Badge variant="secondary" size="sm">
                      L{line}
                    </Badge>
                  </button>
                  {canWrite && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      aria-label={`Fix with AI: ${message}`}
                      onClick={() => void fix(problem)}
                    >
                      <Sparkles aria-hidden="true" />
                      <span>Fix with AI</span>
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function CompileLog() {
  const { projectId } = useWorkspace();
  const jobId = useProject(({ builds }) => builds.finishedId);
  const { data, error } = useQuery({
    ...buildLogQuery(projectId, jobId ?? ""),
    enabled: jobId !== null,
    placeholderData: keepPreviousData,
  });
  if (jobId === null)
    return (
      <p className={styles.muted}>Compile the project to see its log here.</p>
    );
  if (error)
    return (
      <p className={styles.muted} role="alert">
        {requestErrorMessage(error, "Could not load the log.")}
      </p>
    );
  if (data === undefined)
    return (
      <p className={styles.muted} role="status">
        Loading the log…
      </p>
    );
  return <pre className={styles.preLog}>{data}</pre>;
}
