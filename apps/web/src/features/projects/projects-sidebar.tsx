import { Folders, Trash2 } from "@lucide/solid";
import { useLocation } from "@solidjs/router";
import { PartAttributesProvider } from "@ui-sdk/solid/primitive";
import { createMemo, For, Loading, type ParentProps } from "solid-js";

import { sidebar } from "#/components/sidebar/sidebar";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarItem,
  SidebarLabel,
  SidebarLink,
  SidebarList,
} from "#/components/sidebar/sidebar-parts";
import { loadRecentProjects } from "#/features/projects/load";
import { UserMenu } from "#/features/settings/user-menu";

const classes: Record<string, string> = {
  root: "bg-muted flex h-full w-60 shrink-0 flex-col gap-4 overflow-x-hidden overflow-y-auto p-2 transition-[width] duration-200 ease-out data-collapsed:w-12",
  content: "flex min-h-0 flex-1 flex-col gap-4",
  footer: "group/footer shrink-0",
  group: "grid gap-0.5",
  "group-label":
    "text-muted-foreground h-6 truncate px-2 text-xs leading-6 font-medium transition-opacity data-collapsed:opacity-0",
  list: "grid gap-0.5",
  link: "text-muted-foreground hover:bg-background/70 hover:text-foreground data-current:bg-background data-current:text-foreground focus-visible:ring-ring relative flex h-8 w-full min-w-0 shrink-0 items-center gap-2 overflow-hidden rounded-md px-2 text-sm whitespace-nowrap outline-none focus-visible:ring-2 data-collapsed:w-8 [&>svg]:size-4 [&>svg]:shrink-0",
  label: "min-w-0 truncate data-collapsed:sr-only",
};

function ProjectsSidebarLink(
  props: ParentProps<{ href: string; label: string; current?: boolean }>,
) {
  return (
    <SidebarItem>
      <SidebarLink href={props.href} current={props.current}>
        {props.children}
        <SidebarLabel>{props.label}</SidebarLabel>
      </SidebarLink>
    </SidebarItem>
  );
}

export function ProjectsSidebar() {
  const location = useLocation();
  const trash = () =>
    new URLSearchParams(location.search).get("view") === "trash";
  const recent = createMemo(() => loadRecentProjects("/projects"));

  return (
    <PartAttributesProvider
      primitive={sidebar}
      attributes={(slot, partProps) => ({
        ...partProps,
        class: [classes[slot] ?? "", partProps.class],
      })}
    >
      <Sidebar aria-label="Projects">
        <SidebarContent>
          <SidebarList>
            <ProjectsSidebarLink
              href="/projects"
              label="Projects"
              current={location.pathname === "/projects" && !trash()}
            >
              <Folders aria-hidden="true" />
            </ProjectsSidebarLink>
            <ProjectsSidebarLink
              href="/projects?view=trash"
              label="Trash"
              current={location.pathname === "/projects" && trash()}
            >
              <Trash2 aria-hidden="true" />
            </ProjectsSidebarLink>
          </SidebarList>
          <SidebarGroup value="recent">
            <SidebarGroupLabel>Recent</SidebarGroupLabel>
            <Loading>
              <SidebarList>
                <For each={recent()} keyed={(project) => project.id}>
                  {(project) => (
                    <ProjectsSidebarLink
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
                    </ProjectsSidebarLink>
                  )}
                </For>
              </SidebarList>
            </Loading>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <UserMenu />
        </SidebarFooter>
      </Sidebar>
    </PartAttributesProvider>
  );
}
