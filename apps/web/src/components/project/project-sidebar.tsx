import {
  Tooltip,
  TooltipContent,
  TooltipShortcut,
  TooltipTrigger,
} from "@ui-sdk/solid/tooltip";
import { For, Show } from "solid-js";

import { LogoMark } from "~/components/ui/logo";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuLink,
  SidebarSeparator,
} from "~/components/ui/sidebar";
import { UserMenu } from "~/components/workspace/user-menu";
import { type ToolPanelId, toolPanels } from "~/lib/projects/dock-layout";
import { toolShortcuts } from "~/lib/projects/shortcuts";
import { useProject } from "~/providers/project-provider";

import { toolIcons } from "./tool-icons";

const panelGroups: readonly (readonly ToolPanelId[])[] = [
  ["project", "search", "outline", "symbols"],
  ["agent", "chats", "review", "git"],
];

function PanelToggle(props: { id: ToolPanelId }) {
  const project = useProject();
  const { title } = toolPanels[props.id];
  const shortcut = toolShortcuts[props.id];
  const Icon = toolIcons[props.id];
  return (
    <SidebarMenuItem>
      <Tooltip shortcut={shortcut}>
        <TooltipTrigger
          render={(trigger) => (
            <SidebarMenuButton
              {...trigger}
              aria-label={title}
              pressed={project.isToolPanelOpen(props.id)}
              onPressedChange={() => project.toggleToolPanel(props.id)}
              onPointerDown={(event: PointerEvent) => {
                const forward = trigger.onPointerDown;
                if (typeof forward === "function") forward(event);
                project.dragToolPanel(
                  props.id,
                  event,
                  event.currentTarget as HTMLElement,
                );
              }}
            >
              <Icon aria-hidden="true" />
              <SidebarLabel>{title}</SidebarLabel>
            </SidebarMenuButton>
          )}
        />
        <TooltipContent side="right">
          {title}
          <TooltipShortcut />
        </TooltipContent>
      </Tooltip>
    </SidebarMenuItem>
  );
}

export function ProjectSidebar() {
  return (
    <Sidebar expanded={false}>
      <SidebarHeader>
        <SidebarMenuLink href="/projects">
          <LogoMark class="size-5" />
          <SidebarLabel>All projects</SidebarLabel>
        </SidebarMenuLink>
      </SidebarHeader>
      <SidebarSeparator />
      <SidebarContent>
        <For each={panelGroups}>
          {(group, index) => (
            <>
              <Show when={index() > 0}>
                <SidebarSeparator />
              </Show>
              <SidebarMenu>
                <For each={group}>{(id) => <PanelToggle id={id} />}</For>
              </SidebarMenu>
            </>
          )}
        </For>
      </SidebarContent>
      <SidebarSeparator />
      <SidebarFooter>
        <SidebarMenu>
          <PanelToggle id="settings" />
        </SidebarMenu>
        <UserMenu />
      </SidebarFooter>
    </Sidebar>
  );
}
