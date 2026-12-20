import {
  ArrowLeft,
  ChevronDown,
  CircleAlert,
  GitBranch,
  Omega,
  Play,
  Save,
  Settings as SettingsIcon,
  Slash,
} from "@lucide/solid";
import { createFormatForDisplay } from "@tanstack/solid-hotkeys";
import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/solid/toolbar";
import { createMemo, For, Loading } from "solid-js";

import { EditorActionsToolbar } from "~/components/editor/editor-actions-toolbar";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/dropdown-menu";
import { SidebarTrigger } from "~/components/ui/sidebar";
import { Skeleton } from "~/components/ui/skeleton";
import { loadRecentProjects } from "~/data/load-project";
import { projectShortcuts, toolShortcuts } from "~/lib/projects/shortcuts";
import { useProject } from "~/providers/project-provider";

import { ProjectCommandPalette } from "./project-command-palette";
import { useProjectCommands } from "./project-commands";
import { ProjectPresenceFacepile } from "./project-presence-facepile";
import { ShareDialog } from "./share-dialog";

import workspace from "./workspace.module.css";
import buttonStyles from "~/components/ui/button.module.css";

function RecentProjects() {
  const project = useProject();
  const recent = createMemo(() => loadRecentProjects("/projects"));
  return (
    <MenuGroup>
      <MenuGroupLabel>Recent projects</MenuGroupLabel>
      <For
        each={recent().filter((item) => item.id !== project.id)}
        fallback={<MenuItem disabled>No other recent projects</MenuItem>}
      >
        {(item) => (
          <MenuItem
            render={(props) => (
              <a
                {...props}
                class={[props.class, "no-underline"]}
                href={`/project/${item.id}`}
              >
                {props.children}
              </a>
            )}
          >
            <span class="truncate">{item.name}</span>
          </MenuItem>
        )}
      </For>
    </MenuGroup>
  );
}

export function ProjectHeader() {
  const project = useProject();
  const commands = useProjectCommands();
  const display = createFormatForDisplay();

  return (
    <header class="bg-chrome shrink-0">
      <div
        class={[
          workspace.titlebar,
          "grid h-auto min-h-11 grid-cols-[minmax(0,1fr)_auto] gap-y-1 py-1 sm:h-[34px] sm:min-h-0 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,23rem)_minmax(0,1fr)] sm:py-0",
        ]}
      >
        <div class="col-start-1 row-start-1 flex min-w-0 items-center gap-0.5">
          <SidebarTrigger class="size-7" />
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Projects"
            class={workspace.titleIcon}
            render={(props) => (
              <a {...props} href="/projects">
                {props.children}
              </a>
            )}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
          <nav aria-label="Project navigation" class="min-w-0">
            <ol class="flex items-center">
              <li class="min-w-0">
                <h1 class="min-w-0" title={project.name}>
                  <Menu
                    onAction={(value) => {
                      if (value === "worktree") project.toggleToolPanel("git");
                    }}
                  >
                    <MenuTrigger
                      data-variant="ghost"
                      data-size="xs"
                      class={[
                        buttonStyles.button,
                        workspace.titleButton,
                        "max-w-full text-[13px] font-semibold",
                      ]}
                    >
                      <span class="truncate">{project.name}</span>
                      <ChevronDown
                        aria-hidden="true"
                        class="text-muted-foreground size-3 shrink-0"
                      />
                    </MenuTrigger>
                    <MenuContent align="start" class="w-64 max-w-[90vw]">
                      <Loading
                        fallback={
                          <MenuGroup>
                            <MenuGroupLabel>Recent projects</MenuGroupLabel>
                            <MenuItem disabled>
                              <Skeleton class="h-3 w-32" />
                            </MenuItem>
                          </MenuGroup>
                        }
                      >
                        <RecentProjects />
                      </Loading>
                      <MenuSeparator />
                      <MenuItem value="worktree" class="sm:hidden">
                        <MenuItemIcon>
                          <GitBranch aria-hidden="true" />
                        </MenuItemIcon>
                        <span class="truncate">
                          {project.state.gitBranch ?? "Worktree"}
                        </span>
                      </MenuItem>
                      <MenuItem
                        render={(props) => (
                          <a
                            {...props}
                            class={[props.class, "no-underline"]}
                            href="/projects"
                          >
                            {props.children}
                          </a>
                        )}
                      >
                        All projects
                      </MenuItem>
                    </MenuContent>
                  </Menu>
                </h1>
              </li>
              <li class="flex max-w-48 min-w-0 items-center max-sm:hidden">
                <Slash
                  aria-hidden="true"
                  class="text-muted-foreground/60 size-3 shrink-0"
                />
                <Button
                  variant="ghost"
                  size="xs"
                  class={[
                    workspace.titleButton,
                    "text-muted-foreground min-w-0 shrink",
                  ]}
                  title={project.state.gitBranch ?? "Open Git panel"}
                  aria-expanded={
                    project.isToolPanelOpen("git") ? "true" : "false"
                  }
                  onClick={() => project.toggleToolPanel("git")}
                >
                  <GitBranch aria-hidden="true" class="size-3.5 shrink-0" />
                  <span class="truncate">
                    {project.state.gitBranch ?? "Worktree"}
                  </span>
                </Button>
              </li>
            </ol>
          </nav>
        </div>
        <div class="col-span-2 row-start-2 mx-auto w-full max-w-sm sm:col-span-1 sm:col-start-2 sm:row-start-1">
          <ProjectCommandPalette />
        </div>
        <div class="col-start-2 row-start-1 flex min-w-0 items-center justify-end gap-2 sm:col-start-3">
          <ProjectPresenceFacepile />
          <Toolbar aria-label="Project actions" class={workspace.actions}>
            <ToolbarButton
              aria-label="Save"
              title="Save"
              disabled={!commands.canSave()}
              onClick={() => void project.save()}
            >
              <Save aria-hidden="true" />
            </ToolbarButton>
            <ShareDialog projectId={project.id} />
            <ToolbarButton
              aria-label="Settings"
              title="Settings"
              aria-pressed={
                project.isToolPanelOpen("settings") ? "true" : "false"
              }
              onClick={() => project.toggleToolPanel("settings")}
            >
              <SettingsIcon aria-hidden="true" />
              <span class="hidden sm:inline">Settings</span>
            </ToolbarButton>
            <ToolbarButton
              aria-label="Compile"
              title="Compile"
              data-variant="solid"
              disabled={!commands.canCompile()}
              onClick={() => void project.compile()}
            >
              <Play aria-hidden="true" fill="currentColor" />
              <span class="hidden min-[370px]:inline">Compile</span>
            </ToolbarButton>
          </Toolbar>
        </div>
      </div>
      <div class="border-b border-(--hairline)">
        <EditorActionsToolbar
          action={commands.editorAction}
          run={commands.runEditorAction}
        >
          <ToolbarSeparator />
          <ToolbarButton
            class="size-7 shrink-0 border-0 p-0 [&>svg]:size-3.5"
            aria-label="Problems"
            title={`Problems (${display(projectShortcuts.problems)})`}
            onClick={() => project.toggleBottomPanel("problems")}
          >
            <CircleAlert aria-hidden="true" />
          </ToolbarButton>
          <ToolbarButton
            class="size-7 shrink-0 border-0 p-0 [&>svg]:size-3.5"
            aria-label="Symbols"
            title={`Symbols (${display(toolShortcuts.symbols)})`}
            onClick={() => project.toggleToolPanel("symbols")}
          >
            <Omega aria-hidden="true" />
          </ToolbarButton>
        </EditorActionsToolbar>
      </div>
    </header>
  );
}
