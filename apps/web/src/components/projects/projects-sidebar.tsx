import { Folders, Settings, Trash2 } from "@lucide/solid";
import { useLocation, useNavigate } from "@solidjs/router";
import { useShortcut, useShortcutHint } from "@ui-sdk/solid/shortcuts";
import { createMemo, For, Loading, Show, type ParentProps } from "solid-js";

import { UserMenu } from "~/components/settings/user-menu";
import { LogoMark } from "~/components/ui/logo";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuLink,
} from "~/components/ui/sidebar";
import { loadRecentProjects } from "~/data/projects/load";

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
  const keys = () => `mod+${props.index + 1}`;
  useShortcut(
    keys,
    () => navigate(`/project/${props.project.id}`),
    () => ({
      description: `Open ${props.project.name}`,
    }),
  );
  const hint = useShortcutHint(keys);
  return (
    <SidebarMenuItem>
      <SidebarMenuLink
        href={`/project/${props.project.id}`}
        aria-keyshortcuts={hint.ariaKeyshortcuts()}
      >
        <span
          aria-hidden="true"
          class="bg-background border-border flex size-4 shrink-0 items-center justify-center rounded-sm border text-[10px] leading-none font-medium uppercase"
        >
          {props.project.name.trim().charAt(0) || "?"}
        </span>
        <SidebarLabel class="flex-1">{props.project.name}</SidebarLabel>
        <SidebarLabel
          aria-hidden="true"
          class="text-muted-foreground shrink-0 font-sans text-xs tabular-nums"
        >
          <kbd>{hint.text()}</kbd>
        </SidebarLabel>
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
        <Loading>
          <Show when={recent().length}>
            <SidebarGroup value="recent">
              <SidebarGroupLabel>Recent</SidebarGroupLabel>
              <SidebarMenu>
                <For each={recent().slice(0, maxRecent)}>
                  {(project, index) => (
                    <RecentProjectLink project={project} index={index()} />
                  )}
                </For>
              </SidebarMenu>
            </SidebarGroup>
          </Show>
        </Loading>
      </SidebarContent>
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
