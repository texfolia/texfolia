import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CircleX, Info, Sparkles, TriangleAlert, X } from "lucide-react";
import { useMemo } from "react";

import { Badge } from "#components/ui/badge.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "#components/ui/tabs.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#components/ui/tooltip.tsx";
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

const severities = {
  error: {
    rank: 0,
    Icon: CircleX,
    className: "size-3.5 shrink-0 text-destructive",
  },
  warning: {
    rank: 1,
    Icon: TriangleAlert,
    className: "size-3.5 shrink-0 text-warning",
  },
  info: { rank: 2, Icon: Info, className: "size-3.5 shrink-0 text-info" },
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
      className="bg-background flex h-full min-h-0 flex-col"
    >
      <Tabs
        className="min-h-0 flex-1 gap-0"
        value={tab}
        onValueChange={(next) => {
          if (next === "problems" || next === "output")
            workspace.updateBottom({ tab: next });
        }}
      >
        <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b ps-3 pe-1">
          <TabsList
            variant="line"
            className="h-full gap-3 p-0"
            aria-label="Problems and output"
          >
            <TabsTrigger
              value="problems"
              className="h-full px-0 text-[0.8125rem] group-data-horizontal/tabs:after:-bottom-px"
            >
              Problems
              {problems.length > 0 && (
                <Badge variant="secondary">{problems.length}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger
              value="output"
              className="h-full px-0 text-[0.8125rem] group-data-horizontal/tabs:after:-bottom-px"
            >
              Output
            </TabsTrigger>
          </TabsList>
          {display === "open" && !compact && (
            <>
              <div
                className="h-full flex-1 cursor-grab touch-none"
                onPointerDown={(event) =>
                  workspace.dragToolPanel(
                    "problems",
                    event.nativeEvent,
                    event.currentTarget,
                  )
                }
              />
              <ToolMenu id="problems" side="bottom" />
              <Tooltip>
                <TooltipTrigger
                  aria-label="Close panel"
                  onClick={() => workspace.toggleBottomPanel()}
                  render={<Button variant="ghost" size="icon-xs" />}
                >
                  <X aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent side="top">
                  Close panel ({shortcut("view.toggleBottom")})
                </TooltipContent>
              </Tooltip>
            </>
          )}
        </div>
        <TabsContent
          className="min-h-0 flex-1 overflow-auto p-2"
          value="problems"
        >
          <Problems problems={problems} />
        </TabsContent>
        <TabsContent
          className="min-h-0 flex-1 overflow-auto p-2"
          value="output"
        >
          <CompileLog />
        </TabsContent>
      </Tabs>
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
    return <p className="text-muted-foreground p-2 text-xs">No problems</p>;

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
    <div className="flex flex-col gap-2">
      {[...groups].map(([path, items]) => (
        <div key={path}>
          <div className="text-muted-foreground truncate px-2 py-1 text-xs font-medium">
            {path}
          </div>
          <div className="flex flex-col gap-1">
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
                    className="hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs"
                    onClick={() => workspace.revealSource(path, line)}
                  >
                    <Icon className={className} aria-hidden="true" />
                    <span className="sr-only">{severity}:</span>
                    <span className="min-w-0 flex-1 truncate">{message}</span>
                    <Badge variant="secondary">L{line}</Badge>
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
    return <p className="text-muted-foreground p-2 text-xs">No builds yet</p>;
  if (error)
    return (
      <p className="text-muted-foreground p-2 text-xs" role="alert">
        {requestErrorMessage(error, "Could not load the log.")}
      </p>
    );
  if (data === undefined)
    return (
      <p className="text-muted-foreground p-2 text-xs" role="status">
        Loading…
      </p>
    );
  return (
    <pre className="p-3 font-mono text-xs/relaxed whitespace-pre-wrap select-text">
      {data}
    </pre>
  );
}
