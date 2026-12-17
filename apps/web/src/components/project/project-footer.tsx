import {
  Bot,
  CircleAlert,
  CircleX,
  Files,
  GitBranch,
  ListTree,
  MessageSquareText,
  MessagesSquare,
  PanelBottom,
  Search,
  Settings,
} from "@lucide/solid";
import { Button } from "@ui-sdk/solid/button";
import { Toggle, ToggleIcon } from "@ui-sdk/solid/toggle";
import { Toolbar } from "@ui-sdk/solid/toolbar";
import {
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import { createMemo, For } from "solid-js";

import { type ToolPanelId, useProject } from "~/providers/project-provider";

import workspace from "~/styles/workspace.module.css";

type FooterTool = {
  panel: ToolPanelId;
  label: string;
  shortcut: string;
  icon: typeof Files;
};

const leftTools = [
  {
    panel: "chats",
    label: "Chats",
    shortcut: "mod+shift+h",
    icon: MessagesSquare,
  },
  {
    panel: "agent",
    label: "Agent",
    shortcut: "mod+shift+a",
    icon: Bot,
  },
  {
    panel: "search",
    label: "Search",
    shortcut: "mod+shift+f",
    icon: Search,
  },
] as const satisfies readonly FooterTool[];

const rightTools = [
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
    panel: "review",
    label: "Review",
    shortcut: "mod+shift+r",
    icon: MessageSquareText,
  },
  {
    panel: "project",
    label: "Project",
    shortcut: "mod+shift+e",
    icon: Files,
  },
  {
    panel: "settings",
    label: "Settings",
    shortcut: "mod+,",
    icon: Settings,
  },
] as const satisfies readonly FooterTool[];

export function ProjectFooter() {
  const project = useProject();

  const activePath = () => {
    const id = project.activePanelId();
    if (!id) return "";
    return project.paths().get(id) ?? project.layout().panels[id]?.title ?? "";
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
        <For each={leftTools}>
          {(item) => {
            const Icon = item.icon;
            return (
              <Tooltip shortcut={item.shortcut}>
                <TooltipTrigger
                  render={(triggerProps) => (
                    <Toggle
                      {...triggerProps}
                      aria-label={item.label}
                      pressed={project.isToolPanelOpen(item.panel)}
                      onPressedChange={() =>
                        project.toggleToolPanel(item.panel)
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

      <Toolbar aria-label="Workspace dock panels" class="ms-auto">
        <For each={rightTools}>
          {(item) => {
            const Icon = item.icon;
            return (
              <Tooltip shortcut={item.shortcut}>
                <TooltipTrigger
                  render={(triggerProps) => (
                    <Toggle
                      {...triggerProps}
                      aria-label={item.label}
                      pressed={project.isToolPanelOpen(item.panel)}
                      onPressedChange={() =>
                        project.toggleToolPanel(item.panel)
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
      </Toolbar>
    </footer>
  );
}
