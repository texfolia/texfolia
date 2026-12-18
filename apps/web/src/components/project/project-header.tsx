import {
  ArrowLeft,
  ChevronDown,
  GitBranch,
  Play,
  Save,
  Slash,
  Settings as SettingsIcon,
} from "@lucide/solid";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import {
  Toolbar,
  ToolbarButton,
  ToolbarSeparator,
} from "@ui-sdk/solid/toolbar";
import { createMemo, For, Loading } from "solid-js";

import { Button } from "~/components/ui/button";
import { SidebarTrigger } from "~/components/ui/sidebar";
import { Skeleton } from "~/components/ui/skeleton";
import { loadRecentProjects } from "~/data/projects/load";
import { useProject } from "~/providers/project-provider";

import { ProjectCommandPalette } from "./project-command-palette";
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

  return (
    <header class={workspace.titlebar}>
      <div class="flex min-w-0 items-center gap-0.5">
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
      <div class="flex shrink-0 items-center gap-2">
        <ProjectPresenceFacepile />
        <Toolbar aria-label="Project actions" class={workspace.actions}>
          <ProjectCommandPalette />
          <ToolbarSeparator class="hidden sm:block" />
          <ToolbarButton
            aria-label="Save"
            title="Save"
            disabled={
              !project.state.canWrite ||
              project.state.saving ||
              project.state.building
            }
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
            disabled={
              !project.state.canWrite ||
              !project.mainFile() ||
              project.state.saving ||
              project.state.building
            }
            onClick={() => void project.compile()}
          >
            <Play aria-hidden="true" fill="currentColor" />
            <span class="hidden min-[370px]:inline">Compile</span>
          </ToolbarButton>
        </Toolbar>
      </div>
    </header>
  );
}
