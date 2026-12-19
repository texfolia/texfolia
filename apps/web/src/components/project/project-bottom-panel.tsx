import { CircleX, Info, TriangleAlert, X } from "@lucide/solid";
import { Button as UiButton } from "@ui-sdk/solid/button";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import { Toolbar, ToolbarButton } from "@ui-sdk/solid/toolbar";
import {
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import {
  createEffect,
  createMemo,
  createSignal,
  For,
  Match,
  Show,
  Switch,
} from "solid-js";

import { logPath } from "~/lib/builds/artifacts";
import type { FileDiagnostic } from "~/lib/editor/latex/analysis/analysis";
import { projectShortcuts } from "~/lib/projects/shortcuts";
import { type BottomPanel, useProject } from "~/providers/project-provider";

// Each tab, in order. Add a tab here and a panel in ProjectBottomPanel.
const bottomPanels = [
  { panel: "problems", label: "Problems" },
  { panel: "output", label: "Output" },
] as const satisfies readonly { panel: BottomPanel; label: string }[];

function isBottomPanel(value: string | null): value is BottomPanel {
  return value === "problems" || value === "output";
}

const severityOrder = { error: 0, warning: 1, info: 2, hint: 3 } as const;

function SeverityIcon(props: { severity: FileDiagnostic["severity"] }) {
  return (
    <Switch
      fallback={<Info class="text-info size-4 shrink-0" aria-hidden="true" />}
    >
      <Match when={props.severity === "error"}>
        <CircleX class="text-destructive size-4 shrink-0" aria-hidden="true" />
      </Match>
      <Match when={props.severity === "warning"}>
        <TriangleAlert
          class="text-warning size-4 shrink-0"
          aria-hidden="true"
        />
      </Match>
    </Switch>
  );
}

/** The project's problems, by file, each opening its line in the editor. */
function ProblemsList() {
  const project = useProject();
  const groups = createMemo(() => {
    const byPath = new Map<string, FileDiagnostic[]>();
    for (const diagnostic of project.problems()) {
      const list = byPath.get(diagnostic.path) ?? [];
      list.push(diagnostic);
      byPath.set(diagnostic.path, list);
    }
    return [...byPath]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, items]) => ({
        path,
        items: items.toSorted(
          (a, b) =>
            severityOrder[a.severity] - severityOrder[b.severity] ||
            a.line - b.line,
        ),
      }));
  });

  return (
    <Show
      when={groups().length > 0}
      fallback={
        <p class="text-muted-foreground p-3 text-sm">No live problems found.</p>
      }
    >
      <ul class="text-sm">
        <For each={groups()}>
          {(group) => (
            <li>
              <p class="text-muted-foreground px-3 pt-2 pb-1 text-xs font-medium">
                {group.path} ({group.items.length})
              </p>
              <ul>
                <For each={group.items}>
                  {(problem) => (
                    <li>
                      <UiButton
                        class="hover:bg-muted focus-visible:bg-muted flex h-auto w-full items-start justify-start gap-2 rounded-none border-0 bg-transparent px-3 py-1 text-start font-normal whitespace-normal outline-none"
                        onClick={() =>
                          project.revealSource(problem.path, problem.line)
                        }
                      >
                        <SeverityIcon severity={problem.severity} />
                        <span class="min-w-0 flex-1">
                          {problem.message}
                          <span class="sr-only"> ({problem.severity})</span>
                        </span>
                        <span class="text-muted-foreground shrink-0 text-xs">
                          Line {problem.line}
                        </span>
                      </UiButton>
                    </li>
                  )}
                </For>
              </ul>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}

/** The last compile's log, read from its outputs. */
function CompileOutput() {
  const project = useProject();
  const [text, setText] = createSignal("");
  const [error, setError] = createSignal("");
  const logUrl = createMemo(() => {
    const files = project.preview.build()?.artifacts?.files ?? [];
    const main = project.mainFile()?.path;
    const named = main ? logPath(main) : undefined;
    const log =
      files.find((file) => file.path === named) ??
      files.find((file) => file.path.endsWith(".log"));
    return log ? project.outputUrl(log.path) : undefined;
  });

  createEffect(
    () => logUrl(),
    (url) => {
      setError("");
      setText("");
      if (!url) return;
      const controller = new AbortController();
      void fetch(url, { signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error("Log unavailable.");
          return response.text();
        })
        .then((content) => {
          if (!controller.signal.aborted) setText(content);
        })
        .catch(() => {
          if (!controller.signal.aborted)
            setError("The compile log could not be loaded.");
        });
      return () => controller.abort();
    },
  );

  return (
    <Switch>
      <Match when={error()}>
        <p class="text-destructive p-3 text-sm">{error()}</p>
      </Match>
      <Match when={!logUrl()}>
        <p class="text-muted-foreground p-3 text-sm">
          Compile the project to see its log here.
        </p>
      </Match>
      <Match when>
        <pre class="p-3 font-mono text-xs whitespace-pre-wrap select-text">
          {text()}
        </pre>
      </Match>
    </Switch>
  );
}

/** Tabs under the editor for what the project's tools report. */
export function ProjectBottomPanel() {
  const project = useProject();
  const problemCount = () => project.problems().length;

  return (
    <section
      id="panel-bottom"
      aria-label="Bottom panel"
      class="border-border flex h-full min-h-0 flex-col border-t"
    >
      <Tabs
        value={project.state.bottomPanel}
        onValueChange={(value) => {
          if (isBottomPanel(value)) project.showBottomPanel(value);
        }}
        class="flex min-h-0 max-w-none flex-1 flex-col gap-0"
      >
        <div class="flex shrink-0 items-center justify-between gap-2 px-2">
          <TabsList aria-label="Bottom panel tabs">
            <For each={bottomPanels}>
              {(item) => (
                <TabsTab value={item.panel}>
                  {item.label}
                  <Show when={item.panel === "problems" && problemCount()}>
                    {(count) => (
                      <span class="bg-muted ms-1.5 rounded-full px-1.5 text-xs tabular-nums">
                        {count()}
                      </span>
                    )}
                  </Show>
                </TabsTab>
              )}
            </For>
          </TabsList>
          <Toolbar aria-label="Bottom panel actions">
            <Tooltip shortcut={projectShortcuts.bottom}>
              <TooltipTrigger
                render={(triggerProps) => (
                  <ToolbarButton
                    {...triggerProps}
                    aria-label="Close panel"
                    onClick={() => project.setBottomOpen(false)}
                  >
                    <X aria-hidden="true" />
                  </ToolbarButton>
                )}
              />
              <TooltipContent side="top">
                Close panel
                <TooltipShortcut />
              </TooltipContent>
            </Tooltip>
          </Toolbar>
        </div>
        <TabsPanel value="problems" class="min-h-0 flex-1 overflow-y-auto p-0">
          <ProblemsList />
        </TabsPanel>
        <TabsPanel value="output" class="min-h-0 flex-1 overflow-y-auto p-0">
          <CompileOutput />
        </TabsPanel>
      </Tabs>
    </section>
  );
}
