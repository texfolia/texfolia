import { Button } from "@ui-sdk/react/button";
import { CircleAlert, CircleX, PanelBottom } from "lucide-react";

import * as Toggle from "#lib/components/ui/toggle.tsx";
import * as Tooltip from "#lib/components/ui/tooltip.tsx";
import {
  useShortcuts,
  type WorkspaceCommands,
} from "#lib/projects/commands.ts";
import { toolPanels } from "#lib/projects/dock-layout.ts";
import { isSidebarTool, type Side } from "#lib/projects/sidebar-layout.ts";
import {
  useActiveFile,
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { problemsOf } from "#lib/projects/workspace-state.ts";

import { preloadToolPanel } from "./project-tool-panel.tsx";
import type { SidebarDrop } from "./sidebar-drag.ts";
import { toolIcons } from "./tool-icons.ts";

import styles from "./project-panels.module.css";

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

export function ProjectFooter({
  commands,
  preview,
}: CommandProps & { preview: SidebarDrop | null }) {
  const shortcut = useShortcuts();
  const engine = useProject((project) => project.engine);
  const workspace = useWorkspace();
  const bottomOpen = useWorkspaceState(
    (state) => state.bottom.display === "open",
  );

  return (
    <footer aria-label="Project status" className={styles.footer}>
      <div className={styles.footerLeft}>
        <SidebarControls side="left" preview={preview} />

        <span className={styles.footerDivider} aria-hidden="true" />

        <ProblemCounts commands={commands} />

        <Tooltip.Root>
          <Tooltip.Trigger
            aria-label="Show Output"
            onPointerDown={(event) =>
              workspace.dragToolPanel(
                "problems",
                event.nativeEvent,
                event.currentTarget,
              )
            }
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

        <SidebarControls side="right" preview={preview} />
      </div>
    </footer>
  );
}

function SidebarControls({
  side,
  preview,
}: {
  side: Side;
  preview: SidebarDrop | null;
}) {
  const workspace = useWorkspace();
  const shortcut = useShortcuts();
  const { active, collapsed, panels } = useWorkspaceState(
    (state) => state.sidebars[side],
  );
  const drop = preview?.side === side ? preview : null;
  const buttons = panels.map((id) => {
    const Icon = toolIcons[id];
    const { title } = toolPanels[id];
    return (
      <Tooltip.Root key={id}>
        <Tooltip.Trigger
          aria-label={title}
          data-tool={id}
          data-moving={drop?.id === id ? "" : undefined}
          aria-controls={`sidebar-${side}`}
          className={styles.sidebarToggle}
          onPointerEnter={() => preloadToolPanel(id)}
          onFocus={() => preloadToolPanel(id)}
          onPointerDown={(event) =>
            workspace.dragToolPanel(id, event.nativeEvent, event.currentTarget)
          }
          render={<Toggle.Root value={id} />}
        >
          <Icon aria-hidden="true" />
        </Tooltip.Trigger>
        <Tooltip.Content side="top">
          {title} ({shortcut(`panel.${id}`)})
        </Tooltip.Content>
      </Tooltip.Root>
    );
  });
  if (drop) {
    const Icon = toolIcons[drop.id];
    const source = panels.indexOf(drop.id);
    const index = drop.index + (source >= 0 && source <= drop.index ? 1 : 0);
    buttons.splice(
      index,
      0,
      <span
        key="preview"
        data-insertion-preview={drop.id}
        className={styles.insertionPreview}
        aria-hidden="true"
      >
        <Icon />
      </span>,
    );
  }
  return (
    <Toggle.Group
      aria-label={
        side === "left" ? "Left sidebar panels" : "Right sidebar panels"
      }
      className={styles.footerGroup}
      data-sidebar-controls={side}
      value={active && !collapsed ? [active] : []}
      onValueChange={([id]) => {
        if (id === undefined) workspace.selectSidebar(side, null);
        else if (isSidebarTool(id) && panels.includes(id))
          workspace.selectSidebar(side, id);
      }}
    >
      {buttons}
    </Toggle.Group>
  );
}

function ProblemCounts({ commands }: CommandProps) {
  const shortcut = useShortcuts();
  const problems = problemsOf(
    useWorkspaceState((state) => state.diagnosticsByPath),
  );
  const bottomOpen = useWorkspaceState(
    (state) => state.bottom.display === "open",
  );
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
        <span className="min-w-[2ch] text-start">{errors}</span>
        <CircleAlert
          aria-hidden="true"
          className={warnings ? styles.iconWarning : undefined}
        />
        <span className="min-w-[2ch] text-start">{warnings}</span>
      </Tooltip.Trigger>
      <Tooltip.Content side="top">
        Problems ({shortcut("panel.problems")})
      </Tooltip.Content>
    </Tooltip.Root>
  );
}

export function LiveStatus() {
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
      {/* Has its place before there is a cursor, and room for longer numbers. */}
      <span className={`${styles.fileMetaItem} min-w-[14ch]`}>
        {cursor && `Ln ${cursor.line}, Col ${cursor.col}`}
      </span>
      <span className={styles.fileMetaItem}>UTF-8</span>
      <span className={styles.fileMetaItem}>
        {languages[extension] ?? "Plain Text"}
      </span>
    </div>
  );
}
