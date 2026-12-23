import { CircleX, Info, TriangleAlert, X } from "lucide-react";
import { useMemo } from "react";

import { Badge } from "#lib/components/ui/badge.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Tabs from "#lib/components/ui/tabs.tsx";
import * as Tooltip from "#lib/components/ui/tooltip.tsx";
import { useShortcuts } from "#lib/projects/commands.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { problemsOf } from "#lib/projects/workspace-state.ts";

import styles from "./project-panels.module.css";

const severities = {
  error: { rank: 0, Icon: CircleX, className: styles.iconError },
  warning: { rank: 1, Icon: TriangleAlert, className: styles.iconWarning },
  info: { rank: 2, Icon: Info, className: styles.iconInfo },
};

export function ProjectBottomPanel() {
  const workspace = useWorkspace();
  const shortcut = useShortcuts();
  const tab = useWorkspaceState(({ bottomTab }) => bottomTab);
  const byPath = useWorkspaceState((state) => state.diagnosticsByPath);
  const problems = useMemo(() => problemsOf(byPath), [byPath]);

  return (
    <section
      id="panel-bottom"
      aria-label="Bottom panel"
      className={styles.panel}
    >
      <div className={styles.panelHeader}>
        <Tabs.Root
          value={tab}
          onValueChange={(next) => {
            if (next === "problems" || next === "output")
              workspace.update({ bottomTab: next });
          }}
        >
          <Tabs.List variant="underline">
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
        </Tabs.Root>

        <Tooltip.Root>
          <Tooltip.Trigger
            aria-label="Close panel"
            onClick={() => workspace.update({ bottomOpen: false })}
            render={<Button variant="ghost" size="icon-xs" />}
          >
            <X aria-hidden="true" />
          </Tooltip.Trigger>
          <Tooltip.Content side="top">
            Close panel ({shortcut("view.toggleBottom")})
          </Tooltip.Content>
        </Tooltip.Root>
      </div>

      <div className={styles.panelScroll}>
        {tab === "problems" ? <Problems problems={problems} /> : <CompileLog />}
      </div>
    </section>
  );
}

function Problems({ problems }: { problems: ReturnType<typeof problemsOf> }) {
  const workspace = useWorkspace();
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
            {items.map(({ severity, line, from, to, message }) => {
              const { Icon, className } = severities[severity];
              return (
                <button
                  key={`${from}:${to}:${message}`}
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
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function CompileLog() {
  const log = useProject(
    ({ builds }) =>
      builds.find(({ status }) => status === "succeeded" || status === "failed")
        ?.log,
  );
  if (!log)
    return (
      <p className={styles.muted}>Compile the project to see its log here.</p>
    );
  return <pre className={styles.preLog}>{log}</pre>;
}
