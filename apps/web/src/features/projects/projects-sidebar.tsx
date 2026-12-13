import { Folders, Trash2 } from "@lucide/solid";
import { useLocation } from "@solidjs/router";
import { createMemo, For, Loading, type ParentProps } from "solid-js";

import { AppSidebar, AppSidebarLink } from "#/components/sidebar/app-sidebar";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarList,
} from "#/components/sidebar/sidebar-parts";
import { loadRecentProjects } from "#/features/projects/load";
import { UserMenu } from "#/features/settings/user-menu";

export function ProjectsSidebar(props: ParentProps<{ collapsible?: boolean }>) {
  const location = useLocation();
  const trash = () =>
    new URLSearchParams(location.search).get("view") === "trash";
  const recent = createMemo(() => loadRecentProjects("/projects"));

  return (
    <AppSidebar
      label="Projects"
      collapsible={props.collapsible}
      footer={<UserMenu />}
    >
      <SidebarList>
        <AppSidebarLink
          href="/projects"
          label="Projects"
          current={location.pathname === "/projects" && !trash()}
        >
          <Folders aria-hidden="true" />
        </AppSidebarLink>
        <AppSidebarLink
          href="/projects?view=trash"
          label="Trash"
          current={location.pathname === "/projects" && trash()}
        >
          <Trash2 aria-hidden="true" />
        </AppSidebarLink>
        {props.children}
      </SidebarList>
      <SidebarGroup value="recent">
        <SidebarGroupLabel>Recent</SidebarGroupLabel>
        <Loading>
          <SidebarList>
            <For each={recent()} keyed={(project) => project.id}>
              {(project) => (
                <AppSidebarLink
                  href={`/project/${project().id}`}
                  label={project().name}
                  current={location.pathname === `/project/${project().id}`}
                >
                  <span
                    aria-hidden="true"
                    class="bg-background border-border flex size-4 shrink-0 items-center justify-center rounded-sm border text-[10px] leading-none font-medium uppercase"
                  >
                    {project().name.trim().charAt(0) || "?"}
                  </span>
                </AppSidebarLink>
              )}
            </For>
          </SidebarList>
        </Loading>
      </SidebarGroup>
    </AppSidebar>
  );
}
