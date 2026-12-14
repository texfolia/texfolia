import { Folders, Settings, Trash2 } from "@lucide/solid";
import { useLocation, useNavigate } from "@solidjs/router";
import { PartAttributesProvider } from "@ui-sdk/solid/primitive";
import { useShortcut, useShortcutHint } from "@ui-sdk/solid/shortcuts";
import { createMemo, For, Loading, Show, type ParentProps } from "solid-js";

import { LogoMark } from "#/components/logo";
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
  root: "bg-muted flex h-full w-60 shrink-0 flex-col gap-2 overflow-x-hidden overflow-y-auto p-2 transition-[width] duration-200 ease-out data-collapsed:w-12",
  content: "flex min-h-0 flex-1 flex-col gap-4",
  footer: "group/footer flex shrink-0 flex-col gap-0.5",
  group: "grid gap-0.5",
  "group-label":
    "text-muted-foreground h-6 truncate px-2 text-xs leading-6 font-medium transition-opacity data-collapsed:opacity-0",
  list: "grid gap-0.5",
  item: "min-w-0",
  link: "text-muted-foreground no-underline hover:bg-background/70 hover:text-foreground data-current:bg-background data-current:text-foreground focus-visible:ring-ring relative flex h-8 w-full min-w-0 shrink-0 items-center gap-2 overflow-hidden rounded-md px-2 text-sm whitespace-nowrap outline-none focus-visible:ring-2 data-collapsed:w-8 [&>svg]:size-4 [&>svg]:shrink-0",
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
    <SidebarItem>
      <SidebarLink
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
          class="text-muted-foreground/70 shrink-0 font-sans text-xs tabular-nums"
        >
          <kbd>{hint.text()}</kbd>
        </SidebarLabel>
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
          <a
            href="/projects"
            class="text-foreground focus-visible:ring-ring flex h-10 shrink-0 items-center gap-2 rounded-md px-1.5 no-underline outline-none focus-visible:ring-2"
          >
            <LogoMark class="size-6" />
            <SidebarLabel class="text-[15px] font-semibold tracking-tight">
              Texfolia
            </SidebarLabel>
          </a>
          <SidebarList>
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
          </SidebarList>
          <div class="flex-1" />
          <Loading>
            <Show when={recent().length}>
              <SidebarGroup value="recent">
                <SidebarGroupLabel>Recent</SidebarGroupLabel>
                <SidebarList>
                  <For each={recent().slice(0, maxRecent)}>
                    {(project, index) => (
                      <RecentProjectLink project={project} index={index()} />
                    )}
                  </For>
                </SidebarList>
              </SidebarGroup>
            </Show>
          </Loading>
        </SidebarContent>
        <SidebarFooter>
          <SidebarList>
            <ProjectsSidebarLink
              href="/settings/preferences"
              label="Settings"
              current={location.pathname.startsWith("/settings")}
            >
              <Settings aria-hidden="true" />
            </ProjectsSidebarLink>
          </SidebarList>
          <UserMenu />
        </SidebarFooter>
      </Sidebar>
    </PartAttributesProvider>
  );
}
