import { Button } from "@ui-sdk/react/button";
import { Toolbar } from "@ui-sdk/react/toolbar";
import { CircleAlert, CircleX, PanelBottom, Sparkles } from "lucide-react";
import type { ReactNode } from "react";

import { findDockGroupByPanel } from "#lib/components/ui/dock/layout.ts";
import * as Tooltip from "#lib/components/ui/tooltip.tsx";
import {
  useShortcuts,
  type WorkspaceCommands,
} from "#lib/projects/commands.ts";
import { type ToolPanelId, toolPanels } from "#lib/projects/dock-layout.ts";
import {
  useActiveFile,
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { problemsOf } from "#lib/projects/workspace-state.ts";

import { toolIcons } from "./tool-icons.ts";

import styles from "./project-panels.module.css";

const leftPanels = [
  "project",
  "search",
  "outline",
  "symbols",
  "git",
  "review",
] as const satisfies ToolPanelId[];

const engineLabels = {
  pdflatex: "pdfLaTeX",
  xelatex: "XeLaTeX",
  lualatex: "LuaLaTeX",
};

const languages: Record<string, string> = {
  tex: "LaTeX",
  sty: "LaTeX",
  cls: "LaTeX",
  bib: "BibTeX",
  md: "Markdown",
  mdx: "Markdown",
  json: "JSON",
  toml: "TOML",
  yaml: "YAML",
  yml: "YAML",
  svg: "SVG",
};

interface CommandProps {
  commands: WorkspaceCommands;
}

export function ProjectFooter({ commands }: CommandProps) {
  const shortcut = useShortcuts();
  const engine = useProject((project) => project.engine);
  const bottomOpen = useWorkspaceState((state) => state.bottomOpen);

  return (
    <footer aria-label="Project status" className={styles.footer}>
      <div className={styles.footerLeft}>
        <Toolbar aria-label="Workspace panels" className={styles.footerGroup}>
          {leftPanels.map((id) => {
            const Icon = toolIcons[id];
            return (
              <PanelLauncher
                key={id}
                id={id}
                commands={commands}
                className={styles.statusIconBtn}
              >
                <Icon aria-hidden="true" />
              </PanelLauncher>
            );
          })}
        </Toolbar>

        <span className={styles.footerDivider} aria-hidden="true" />

        <ProblemCounts commands={commands} />

        <Tooltip.Root>
          <Tooltip.Trigger
            aria-label="Bottom panel"
            aria-controls={bottomOpen ? "panel-bottom" : undefined}
            data-open={bottomOpen ? "" : undefined}
            className={styles.statusIconBtn}
            onClick={() => commands.run("panel.output")}
            render={<Button />}
          >
            <PanelBottom aria-hidden="true" />
          </Tooltip.Trigger>
          <Tooltip.Content side="top">
            Output ({shortcut("view.toggleBottom")})
          </Tooltip.Content>
        </Tooltip.Root>

        <LiveStatus />
      </div>

      <div className={styles.footerRight}>
        <FileInfo />

        <Button
          aria-label={`LaTeX engine: ${engineLabels[engine]}`}
          className={styles.statusBtn}
          onClick={() => commands.run("panel.settings")}
        >
          <span>{engineLabels[engine]}</span>
        </Button>

        <span className={styles.footerDivider} aria-hidden="true" />

        <Toolbar aria-label="Agent tools" className={styles.footerGroup}>
          <PanelLauncher
            id="chats"
            commands={commands}
            className={styles.statusIconBtn}
          >
            <toolIcons.chats aria-hidden="true" />
          </PanelLauncher>
          <PanelLauncher
            id="agent"
            commands={commands}
            className={styles.agentLauncherBtn}
          >
            <Sparkles aria-hidden="true" />
            <span>Agent</span>
          </PanelLauncher>
        </Toolbar>
      </div>
    </footer>
  );
}

function PanelLauncher({
  id,
  commands,
  className,
  children,
}: CommandProps & {
  id: Exclude<ToolPanelId, "settings">;
  className?: string;
  children: ReactNode;
}) {
  const workspace = useWorkspace();
  const open = useWorkspaceState(({ layout }) =>
    Boolean(findDockGroupByPanel(layout.root, id)),
  );
  const active = useWorkspaceState(({ layout }) => layout.activePanelId === id);
  const { title } = toolPanels[id];
  const shortcut = useShortcuts();

  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        aria-label={title}
        data-open={open ? "" : undefined}
        data-active={active ? "" : undefined}
        className={className}
        onClick={() => commands.run(`panel.${id}`)}
        onPointerDown={(event) =>
          workspace.dragToolPanel(id, event.nativeEvent, event.currentTarget)
        }
        render={<Button />}
      >
        {children}
      </Tooltip.Trigger>
      <Tooltip.Content side="top">
        {title} ({shortcut(`panel.${id}`)})
      </Tooltip.Content>
    </Tooltip.Root>
  );
}

function ProblemCounts({ commands }: CommandProps) {
  const shortcut = useShortcuts();
  const problems = problemsOf(
    useWorkspaceState((state) => state.diagnosticsByPath),
  );
  const bottomOpen = useWorkspaceState((state) => state.bottomOpen);
  const count = (severity: string) =>
    problems.filter((problem) => problem.severity === severity).length;
  const errors = count("error");
  const warnings = count("warning");

  return (
    <Tooltip.Root>
      <Tooltip.Trigger
        aria-label="Problems"
        className={styles.statusBtn}
        aria-controls={bottomOpen ? "panel-bottom" : undefined}
        onClick={() => commands.run("panel.problems")}
        render={<Button />}
      >
        <CircleX
          aria-hidden="true"
          className={errors ? styles.iconError : undefined}
        />
        <span>{errors}</span>
        <CircleAlert
          aria-hidden="true"
          className={warnings ? styles.iconWarning : undefined}
        />
        <span>{warnings}</span>
      </Tooltip.Trigger>
      <Tooltip.Content side="top">
        Problems ({shortcut("panel.problems")})
      </Tooltip.Content>
    </Tooltip.Root>
  );
}

function LiveStatus() {
  const status = useWorkspaceState(({ compiling, saving, statusText }) =>
    compiling ? "Compiling…" : saving ? "Saving…" : statusText,
  );
  return (
    <span className={styles.footerLiveStatus} role="status" aria-live="polite">
      {status}
    </span>
  );
}

function FileInfo() {
  const file = useActiveFile();
  const cursor = useWorkspaceState((state) => state.cursor);
  if (!file) return null;
  const extension = file.path.toLowerCase().split(".").at(-1) ?? "";
  return (
    <div className={styles.fileInfoGroup}>
      {cursor && (
        <span className={styles.fileMetaItem}>
          Ln {cursor.line}, Col {cursor.col}
        </span>
      )}
      <span className={styles.fileMetaItem}>UTF-8</span>
      <span className={styles.fileMetaItem}>
        {languages[extension] ?? "Plain Text"}
      </span>
    </div>
  );
}
