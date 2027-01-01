import {
  Alert02Icon,
  CancelCircleIcon,
  GitBranchIcon,
  PanelBottomIcon,
} from "@hugeicons/core-free-icons";
import { useSelector } from "@tanstack/react-store";
import { Button } from "@ui-sdk/react/button";
import { cn } from "cn";
import { type KeyboardEvent, useMemo } from "react";

import {
  ContextMenu,
  ContextMenuTrigger,
} from "#components/ui/context-menu.tsx";
import { Icon } from "#components/ui/icon.tsx";
import { ToggleGroup } from "#components/ui/toggle-group.tsx";
import { Toggle } from "#components/ui/toggle.tsx";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "#components/ui/tooltip.tsx";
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
import { type Cursor, problemsOf } from "#lib/projects/workspace-state.ts";

import type { SidebarDrop } from "./sidebar-drag.ts";
import { toolIcons, ToolMenuContent } from "./tool-menu.tsx";
import { preloadToolPanel } from "./tool-panel.tsx";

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

const statusClass =
  "inline-flex h-5 shrink-0 items-center gap-1 rounded-sm px-1.5 whitespace-nowrap tabular-nums outline-none [&_svg]:size-3.5 [&_svg]:shrink-0";
const statusButtonClass = cn(
  statusClass,
  "hover:bg-accent hover:text-foreground focus-visible:ring-ring/30 aria-expanded:bg-accent aria-expanded:text-foreground transition-colors focus-visible:ring-2",
);

const start: Cursor = { line: 1, col: 1, selected: 0 };

export function ProjectFooter({
  commands,
  preview,
}: {
  commands: WorkspaceCommands;
  preview: SidebarDrop | null;
}) {
  const engine = useProject((project) => project.engine);
  const branch = useProject(({ gitBranch }) => gitBranch ?? "main");

  return (
    <footer
      aria-label="Project status"
      className="bg-sidebar text-muted-foreground flex h-7 shrink-0 items-center justify-between gap-3 border-t px-1.5 text-xs select-none"
    >
      <div className="flex min-w-0 items-center gap-1">
        <SidebarControls side="left" preview={preview} />
        <span
          className="bg-border mx-1 h-3.5 w-px shrink-0"
          aria-hidden="true"
        />
        <Button
          aria-label={`Git branch: ${branch}`}
          title={`Git branch: ${branch}`}
          className={cn(statusButtonClass, "max-w-48 min-w-0 shrink")}
          onClick={() => commands.run("panel.git")}
        >
          <Icon icon={GitBranchIcon} />
          <span className="truncate">{branch}</span>
        </Button>
        <BottomPanelControls />
        <LiveStatus />
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <FileInfo />
        <Button
          aria-label={`LaTeX engine: ${engineLabels[engine]}`}
          className={statusButtonClass}
          onClick={() => commands.run("panel.settings")}
        >
          {engineLabels[engine]}
        </Button>
        <span
          className="bg-border mx-1 h-3.5 w-px shrink-0"
          aria-hidden="true"
        />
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
    const icon = toolIcons[id];
    const { title } = toolPanels[id];
    return (
      <ContextMenu key={id}>
        <Tooltip>
          <TooltipTrigger
            aria-label={title}
            data-tool={id}
            data-moving={drop?.id === id ? "" : undefined}
            aria-controls={`sidebar-${side}`}
            className="aria-pressed:bg-accent aria-pressed:text-foreground touch-none rounded-sm data-moving:pointer-events-none data-moving:absolute data-moving:opacity-0 sm:h-5"
            onPointerEnter={() => preloadToolPanel(id)}
            onFocus={() => preloadToolPanel(id)}
            onKeyDown={openContextMenu}
            onPointerDown={(event) =>
              workspace.dragToolPanel(
                id,
                event.nativeEvent,
                event.currentTarget,
              )
            }
            render={
              <ContextMenuTrigger render={<Toggle size="xs" value={id} />} />
            }
          >
            <Icon icon={icon} />
          </TooltipTrigger>
          <TooltipContent side="top">
            {title} ({shortcut(`panel.${id}`)})
          </TooltipContent>
        </Tooltip>
        <ToolMenuContent id={id} side={side} />
      </ContextMenu>
    );
  });
  if (drop) {
    const icon = toolIcons[drop.id];
    const source = panels.indexOf(drop.id);
    const index = drop.index + (source >= 0 && source <= drop.index ? 1 : 0);
    buttons.splice(
      index,
      0,
      <span
        key="preview"
        data-insertion-preview={drop.id}
        className="bg-primary/15 text-foreground outline-primary pointer-events-none inline-grid h-5 w-6 place-items-center rounded-sm outline -outline-offset-1 outline-dashed [&_svg]:size-3.5"
        aria-hidden="true"
      >
        <Icon icon={icon} />
      </span>,
    );
  }
  return (
    <ToggleGroup
      aria-label={
        side === "left" ? "Left sidebar panels" : "Right sidebar panels"
      }
      className="relative h-5 min-w-6 shrink-0 gap-0.5"
      data-sidebar-controls={side}
      value={active && !collapsed ? [active] : []}
      onValueChange={([id]) => {
        if (id === undefined) workspace.selectSidebar(side, null);
        else if (isSidebarTool(id) && panels.includes(id))
          workspace.selectSidebar(side, id);
      }}
    >
      {buttons}
    </ToggleGroup>
  );
}

// Browsers on macOS do not open a context menu for Shift+F10.
function openContextMenu(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "F10" || !event.shiftKey) return;
  event.preventDefault();
  const { left, top } = event.currentTarget.getBoundingClientRect();
  event.currentTarget.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: left,
      clientY: top,
    }),
  );
}

function BottomPanelControls() {
  const workspace = useWorkspace();
  const shortcut = useShortcuts();
  const problems = problemsOf(
    useWorkspaceState((state) => state.diagnosticsByPath),
  );
  const open = useWorkspaceState((state) => state.bottom.open);
  const tab = useWorkspaceState((state) => state.bottom.tab);
  const count = (severity: string) =>
    problems.filter((problem) => problem.severity === severity).length;
  const errors = count("error");
  const warnings = count("warning");

  return (
    <>
      <Tooltip>
        <TooltipTrigger
          aria-label="Problems"
          aria-expanded={open && tab === "problems"}
          aria-controls={open ? "panel-bottom" : undefined}
          className={statusButtonClass}
          onClick={() => workspace.toggleBottomPanel("problems")}
          render={<Button />}
        >
          <Icon
            icon={CancelCircleIcon}
            className={errors ? "text-destructive" : undefined}
          />
          <span>{errors}</span>
          <Icon
            icon={Alert02Icon}
            className={cn("ms-1", warnings > 0 && "text-warning")}
          />
          <span>{warnings}</span>
        </TooltipTrigger>
        <TooltipContent side="top">
          Problems ({shortcut("panel.problems")})
        </TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          aria-label="Bottom panel"
          aria-expanded={open}
          aria-controls={open ? "panel-bottom" : undefined}
          className={statusButtonClass}
          onClick={() => workspace.toggleBottomPanel()}
          render={<Button />}
        >
          <Icon icon={PanelBottomIcon} />
        </TooltipTrigger>
        <TooltipContent side="top">
          Toggle bottom panel ({shortcut("view.toggleBottom")})
        </TooltipContent>
      </Tooltip>
    </>
  );
}

export function LiveStatus() {
  const status = useWorkspaceState(({ compiling, saving, statusText }) =>
    compiling ? "Compiling…" : saving ? "Saving…" : statusText,
  );
  return (
    <span className="truncate px-1.5" role="status" aria-live="polite">
      {status}
    </span>
  );
}

function FileInfo() {
  const { texts } = useWorkspace();
  // The file stays in view beside a PDF or a panel that has the focus.
  const lastId = useWorkspaceState((state) => state.lastFileId);
  const last = useProject(({ nodes }) => nodes.find(({ id }) => id === lastId));
  const file = useActiveFile() ?? last;
  const id = file?.kind === "text" ? file.id : "";
  const { line, col, selected } = useWorkspaceState(
    ({ cursorByFile }) => cursorByFile[id] ?? start,
  );
  // The live text is read only when the file opens, not on every keystroke.
  const source = useSelector(texts, (known) =>
    known[id]?.open ? "open" : known[id],
  );
  const lineEnding = useMemo(
    () => (source && texts.state[id]?.text.includes("\r\n") ? "CRLF" : "LF"),
    [texts, id, source],
  );
  if (!file || !id) return null;
  const extension = file.path.toLowerCase().split(".").at(-1) ?? "";
  return (
    <>
      <span className={statusClass}>
        Ln {line}, Col {col}
        {selected > 0 && ` (${selected} selected)`}
      </span>
      <span className={cn(statusClass, "max-lg:hidden")}>Spaces: 2</span>
      <span className={cn(statusClass, "max-lg:hidden")}>UTF-8</span>
      <span className={cn(statusClass, "max-lg:hidden")}>{lineEnding}</span>
      <span className={statusClass}>
        {languages[extension] ?? "Plain Text"}
      </span>
    </>
  );
}
