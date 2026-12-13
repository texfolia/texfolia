import { Bot, Files, GitBranch, ListTree, Search, Users } from "@lucide/solid";
import { Toggle, ToggleGroup, ToggleIcon } from "@ui-sdk/solid/toggle";
import { Toolbar, ToolbarButton } from "@ui-sdk/solid/toolbar";
import {
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import { For, Show } from "solid-js";

import {
  useProject,
  type RightPanel,
} from "#/features/projects/project-provider";

const rightPanels = [
  {
    panel: "outline",
    label: "Outline",
    shortcut: "mod+shift+o",
    icon: ListTree,
  },
  {
    panel: "collaboration",
    label: "Collaboration",
    shortcut: "mod+shift+u",
    icon: Users,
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
  return (
    value === "outline" ||
    value === "collaboration" ||
    value === "git" ||
    value === "project"
  );
}

export function ProjectFooter() {
  const project = useProject();

  const activePath = () => {
    const id = project.activePanelId();
    if (!id) return "";
    return project.paths().get(id) ?? "";
  };

  return (
    <footer
      aria-label="Project status"
      class="border-border flex shrink-0 items-center justify-between gap-2 border-t px-3 py-1"
    >
      <div class="flex min-w-0 items-center gap-2">
        <Toolbar aria-label="Project tools">
          <Tooltip shortcut="mod+shift+a">
            <TooltipTrigger
              render={(triggerProps) => (
                <Toggle
                  {...triggerProps}
                  aria-label="Agent"
                  aria-controls="sidebar-left"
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
        </Toolbar>

        <Show when={project.state.diagnostics.length > 0}>
          <span>Problems ({project.state.diagnostics.length})</span>
        </Show>
        <span class="truncate" role="status" aria-live="polite">
          {project.state.building
            ? "Compiling…"
            : project.state.saving
              ? "Saving…"
              : project.state.status || "Ready"}
        </span>
      </div>

      <div class="flex min-w-0 items-center gap-2">
        <Show when={activePath()}>
          {(path) => <span class="truncate">{path()}</span>}
        </Show>
        <ToggleGroup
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
                        aria-controls="sidebar-right"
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
      </div>
    </footer>
  );
}
