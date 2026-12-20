import { Folders, Settings, Trash2 } from "@lucide/solid";
import { useLocation, useNavigate } from "@solidjs/router";
import {
  createFormatForAria,
  createFormatForDisplay,
  createHotkey,
  type RegisterableHotkey,
} from "@tanstack/solid-hotkeys";
import { createMemo, For, Loading, type ParentProps, Show } from "solid-js";

import { LogoMark } from "~/components/ui/logo";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarLabel,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuItem,
  SidebarMenuLink,
  SidebarMenuSkeleton,
  SidebarSeparator,
} from "~/components/ui/sidebar";
import { UserMenu } from "~/components/workspace/user-menu";
import { loadRecentProjects } from "~/data/load-project";

function ProjectsSidebarLink(
  props: ParentProps<{ href: string; label: string; current?: boolean }>,
) {
  return (
    <SidebarMenuItem>
      <SidebarMenuLink href={props.href} current={props.current}>
        {props.children}
        <SidebarLabel>{props.label}</SidebarLabel>
      </SidebarMenuLink>
    </SidebarMenuItem>
  );
}

// One shortcut per digit key, ⌘1 to ⌘9.
const maxRecent = 9;

/** A recent project, opened by its link or by ⌘ and its position. */
function RecentProjectLink(props: {
  project: { id: string; name: string };
  index: number;
}) {
  const navigate = useNavigate();
  const formatForDisplay = createFormatForDisplay();
  const formatForAria = createFormatForAria();
  const keys = () => `Mod+${props.index + 1}` as RegisterableHotkey;
  createHotkey(
    keys,
    () => navigate(`/project/${props.project.id}`),
    () => ({
      meta: { name: `Open ${props.project.name}` },
    }),
  );
  return (
    <SidebarMenuItem>
      <SidebarMenuLink
        href={`/project/${props.project.id}`}
        aria-keyshortcuts={formatForAria(keys())}
      >
        <span
          aria-hidden="true"
          class="bg-background border-border flex size-4 shrink-0 items-center justify-center rounded-sm border text-[10px] leading-none font-medium uppercase"
        >
          {props.project.name.trim().charAt(0) || "?"}
        </span>
        <SidebarLabel class="flex-1">{props.project.name}</SidebarLabel>
        <SidebarMenuBadge aria-hidden="true">
          <kbd>{formatForDisplay(keys())}</kbd>
        </SidebarMenuBadge>
      </SidebarMenuLink>
    </SidebarMenuItem>
  );
}

export function ProjectsSidebar() {
  const location = useLocation();
  const trash = () =>
    new URLSearchParams(location.search).get("view") === "trash";
  const recent = createMemo(() => loadRecentProjects("/projects"));

  return (
    <Sidebar>
      <SidebarHeader>
        <SidebarMenuLink href="/projects">
          <LogoMark class="size-6" />
          <SidebarLabel class="text-[15px] font-semibold tracking-tight">
            Texfolia
          </SidebarLabel>
        </SidebarMenuLink>
      </SidebarHeader>
      <SidebarSeparator />
      <SidebarContent>
        <SidebarMenu>
          <ProjectsSidebarLink
            href="/projects"
            label="All projects"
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
        </SidebarMenu>
        <Loading
          fallback={
            <SidebarGroup value="recent-pending">
              <SidebarGroupLabel>Recent</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <For each={[1, 2, 3]}>
                    {() => (
                      <SidebarMenuItem>
                        <SidebarMenuSkeleton showIcon badge />
                      </SidebarMenuItem>
                    )}
                  </For>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          }
        >
          <Show when={recent().length}>
            <SidebarGroup value="recent">
              <SidebarGroupLabel>Recent</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <For each={recent().slice(0, maxRecent)}>
                    {(project, index) => (
                      <RecentProjectLink project={project} index={index()} />
                    )}
                  </For>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </Show>
        </Loading>
      </SidebarContent>
      <SidebarSeparator />
      <SidebarFooter>
        <SidebarMenu>
          <ProjectsSidebarLink
            href="/settings/preferences"
            label="Settings"
            current={location.pathname.startsWith("/settings")}
          >
            <Settings aria-hidden="true" />
          </ProjectsSidebarLink>
        </SidebarMenu>
        <UserMenu />
      </SidebarFooter>
    </Sidebar>
  );
}
