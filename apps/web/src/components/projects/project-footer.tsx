import {
  Bot,
  CircleAlert,
  CircleX,
  Files,
  GitBranch,
  ListTree,
  MessagesSquare,
  PanelBottom,
  Search,
} from "@lucide/solid";
import { Button } from "@ui-sdk/solid/button";
import { Toggle, ToggleGroup, ToggleIcon } from "@ui-sdk/solid/toggle";
import { Toolbar, ToolbarButton } from "@ui-sdk/solid/toolbar";
import {
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import { createMemo, For } from "solid-js";

import { useProject, type RightPanel } from "~/providers/project-provider";

import workspace from "~/styles/workspace.module.css";

const rightPanels = [
  {
    panel: "outline",
    label: "Outline",
    shortcut: "mod+shift+o",
    icon: ListTree,
  },
  {
    panel: "git",
    label: "Git",
    shortcut: "mod+shift+g",
    icon: GitBranch,
  },
  {
    panel: "project",
    label: "Project",
    shortcut: "mod+shift+e",
    icon: Files,
  },
] as const satisfies readonly {
  panel: RightPanel;
  label: string;
  shortcut: string;
  icon: typeof Files;
}[];

function isRightPanel(value: string): value is RightPanel {
  return value === "outline" || value === "git" || value === "project";
}

export function ProjectFooter() {
  const project = useProject();

  const activePath = () => {
    const id = project.activePanelId();
    if (!id) return "";
    return (
      project.paths().get(id) ??
      (id.startsWith("out:") ? project.layout().panels[id]?.title : "") ??
      ""
    );
  };

  const counts = createMemo(() => {
    let errors = 0;
    let warnings = 0;
    for (const problem of project.problems()) {
      if (problem.severity === "error") errors++;
      else if (problem.severity === "warning") warnings++;
    }
    return { errors, warnings };
  });

  return (
    <footer aria-label="Project status" class={workspace.footer}>
      <Toolbar aria-label="Project tools">
        <Tooltip shortcut="mod+shift+h">
          <TooltipTrigger
            render={(triggerProps) => (
              <Toggle
                {...triggerProps}
                aria-label="Chats"
                aria-controls={
                  project.state.threadsOpen ? "sidebar-threads" : undefined
                }
                pressed={project.state.threadsOpen}
                onPressedChange={(pressed) => project.setThreadsOpen(pressed)}
              >
                <ToggleIcon>
                  <MessagesSquare aria-hidden="true" />
                </ToggleIcon>
              </Toggle>
            )}
          />
          <TooltipContent side="top">
            Chats
            <TooltipShortcut />
          </TooltipContent>
        </Tooltip>
        <Tooltip shortcut="mod+shift+a">
          <TooltipTrigger
            render={(triggerProps) => (
              <Toggle
                {...triggerProps}
                aria-label="Agent"
                aria-controls={
                  project.state.leftOpen ? "sidebar-left" : undefined
                }
                pressed={project.state.leftOpen}
                onPressedChange={(pressed) => project.setLeftOpen(pressed)}
              >
                <ToggleIcon>
                  <Bot aria-hidden="true" />
                </ToggleIcon>
              </Toggle>
            )}
          />
          <TooltipContent side="top">
            Agent
            <TooltipShortcut />
          </TooltipContent>
        </Tooltip>

        <Tooltip shortcut="mod+shift+f">
          <TooltipTrigger
            render={(triggerProps) => (
              <ToolbarButton
                {...triggerProps}
                aria-label="Search in project"
                onClick={() => project.openSearch()}
              >
                <Search aria-hidden="true" />
              </ToolbarButton>
            )}
          />
          <TooltipContent side="top">
            Search in project
            <TooltipShortcut />
          </TooltipContent>
        </Tooltip>
        <Tooltip shortcut="mod+j">
          <TooltipTrigger
            render={(triggerProps) => (
              <Toggle
                {...triggerProps}
                aria-label="Bottom panel"
                aria-controls={
                  project.state.bottomOpen ? "panel-bottom" : undefined
                }
                pressed={project.state.bottomOpen}
                onPressedChange={(pressed) => project.setBottomOpen(pressed)}
              >
                <ToggleIcon>
                  <PanelBottom aria-hidden="true" />
                </ToggleIcon>
              </Toggle>
            )}
          />
          <TooltipContent side="top">
            Bottom panel
            <TooltipShortcut />
          </TooltipContent>
        </Tooltip>
      </Toolbar>

      <div class="flex min-w-0 flex-1 items-center gap-1 max-sm:order-first max-sm:basis-full">
        <Tooltip shortcut="mod+shift+m">
          <TooltipTrigger
            render={(triggerProps) => (
              <Button
                {...triggerProps}
                class={workspace.statusItem}
                aria-label={`Problems: ${counts().errors} errors, ${counts().warnings} warnings`}
                aria-controls={
                  project.state.bottomOpen ? "panel-bottom" : undefined
                }
                onClick={() => project.toggleBottomPanel("problems")}
              >
                <CircleX
                  aria-hidden="true"
                  class={counts().errors ? workspace.statusError : undefined}
                />
                <span>{counts().errors}</span>
                <CircleAlert
                  aria-hidden="true"
                  class={
                    counts().warnings ? workspace.statusWarning : undefined
                  }
                />
                <span>{counts().warnings}</span>
              </Button>
            )}
          />
          <TooltipContent side="top">
            Problems
            <TooltipShortcut />
          </TooltipContent>
        </Tooltip>
        <span
          class={[workspace.statusItem, "min-w-0 truncate"]}
          role="status"
          aria-live="polite"
        >
          {project.state.building
            ? "Compiling…"
            : project.state.saving
              ? "Saving…"
              : project.state.status || "Ready"}
        </span>
        <span
          class={[
            workspace.statusItem,
            "ms-auto min-w-0 truncate max-sm:hidden",
          ]}
          title={activePath()}
        >
          {activePath()}
        </span>
      </div>
      <ToggleGroup
        class="ms-auto"
        aria-label="Right sidebar panels"
        value={project.state.rightPanel ? [project.state.rightPanel] : []}
        onValueChange={(values) => {
          const next = values[0];
          project.setRightPanel(next && isRightPanel(next) ? next : null);
        }}
      >
        <For each={rightPanels}>
          {(item) => {
            const Icon = item.icon;
            return (
              <Tooltip shortcut={item.shortcut}>
                <TooltipTrigger
                  render={(triggerProps) => (
                    <Toggle
                      {...triggerProps}
                      value={item.panel}
                      aria-label={item.label}
                      aria-controls={
                        project.state.rightPanel ? "sidebar-right" : undefined
                      }
                    >
                      <ToggleIcon>
                        <Icon aria-hidden="true" />
                      </ToggleIcon>
                    </Toggle>
                  )}
                />
                <TooltipContent side="top">
                  {item.label}
                  <TooltipShortcut />
                </TooltipContent>
              </Tooltip>
            );
          }}
        </For>
      </ToggleGroup>
    </footer>
  );
}
