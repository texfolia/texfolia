import { ArrowLeft, ChevronDown, GitBranch, Play, Save } from "@lucide/solid";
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
import { createMemo, For, Loading, Show } from "solid-js";

import { PresenceFacepile } from "~/components/collaboration/project-presence";
import { CommandPalette } from "~/components/projects/command-palette";
import {
  ProjectSettingsTrigger,
  type SettingsDialogController,
} from "~/components/settings/project-settings-dialog";
import { ShareDialog } from "~/components/sharing/share-dialog";
import { Breadcrumb, BreadcrumbItem } from "~/components/ui/breadcrumb";
import { Button } from "~/components/ui/button";
import { loadRecentProjects } from "~/data/projects/load";
import { useProject } from "~/providers/project-provider";

import workspace from "~/styles/workspace.module.css";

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

export function ProjectHeader(props: { settings: SettingsDialogController }) {
  const project = useProject();

  return (
    <header class={workspace.titlebar}>
      <div class="flex min-w-0 items-center gap-0.5">
        <Show
          when={project.sidebar()}
          fallback={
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
          }
        >
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Back to editor"
            class={workspace.titleIcon}
            onClick={project.closeSidebar}
          >
            <ArrowLeft aria-hidden="true" />
          </Button>
        </Show>
        <Breadcrumb label="Project navigation">
          <BreadcrumbItem>
            <h1 class="min-w-0" title={project.name}>
              <Menu
                onAction={(value) => {
                  if (value === "worktree") project.toggleRightPanel("git");
                }}
              >
                <MenuTrigger
                  render={(trigger) => (
                    <Button
                      {...trigger}
                      variant="ghost"
                      size="xs"
                      class={[workspace.titleButton, "max-w-full font-medium"]}
                    >
                      <span class="truncate">{project.name}</span>
                      <ChevronDown
                        aria-hidden="true"
                        class="text-muted-foreground size-3 shrink-0"
                      />
                    </Button>
                  )}
                />
                <MenuContent align="start" class="w-64 max-w-[90vw]">
                  <Loading
                    fallback={<MenuItem disabled>Loading projects…</MenuItem>}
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
          </BreadcrumbItem>
          <BreadcrumbItem class="max-w-48 max-sm:hidden">
            <Button
              variant="ghost"
              size="xs"
              class={[
                workspace.titleButton,
                "text-muted-foreground min-w-0 shrink",
              ]}
              title={project.state.gitBranch ?? "Open Git panel"}
              aria-expanded={
                project.state.rightPanel === "git" ? "true" : "false"
              }
              onClick={() => project.toggleRightPanel("git")}
            >
              <GitBranch aria-hidden="true" class="size-3.5 shrink-0" />
              <span class="truncate">
                {project.state.gitBranch ?? "Worktree"}
              </span>
            </Button>
          </BreadcrumbItem>
        </Breadcrumb>
      </div>
      <div class="flex min-w-0 items-center gap-2">
        <PresenceFacepile />
        <Toolbar aria-label="Project actions" class={workspace.actions}>
          <CommandPalette />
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
          <ProjectSettingsTrigger controller={props.settings} />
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
