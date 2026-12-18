import {
  ArrowLeft,
  Bot,
  Building2,
  ChartColumn,
  CreditCard,
  KeyRound,
  Palette,
  Plug,
  SlidersHorizontal,
  UserRound,
} from "@lucide/solid";
import { useLocation } from "@solidjs/router";
import { For } from "solid-js";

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
import { UserMenu } from "~/components/user-menu";

const groups = [
  {
    label: "Personal",
    pages: [
      { id: "preferences", label: "Preferences", icon: SlidersHorizontal },
      { id: "appearance", label: "Appearance", icon: Palette },
      { id: "account", label: "Account", icon: UserRound },
      { id: "connections", label: "Connections", icon: Plug },
    ],
  },
  {
    label: "Workspace",
    pages: [
      { id: "organizations", label: "Organizations", icon: Building2 },
      { id: "billing", label: "Billing", icon: CreditCard },
      { id: "usage", label: "Usage", icon: ChartColumn },
    ],
  },
  {
    label: "Tools",
    pages: [
      { id: "compile-keys", label: "Compile keys", icon: KeyRound },
      { id: "ai", label: "AI", icon: Bot },
    ],
  },
];

export function SettingsSidebar() {
  const location = useLocation();
  return (
    <Sidebar>
      <SidebarHeader class="md:p-3">
        <SidebarMenuLink href="/projects">
          <ArrowLeft aria-hidden="true" class="rtl:rotate-180" />
          <SidebarLabel>Back to projects</SidebarLabel>
        </SidebarMenuLink>
      </SidebarHeader>
      <SidebarContent class="gap-6 py-5 md:px-3">
        <For each={groups}>
          {(group) => (
            <SidebarGroup value={group.label}>
              <SidebarGroupLabel class="mb-2">{group.label}</SidebarGroupLabel>
              <SidebarMenu>
                <For each={group.pages}>
                  {(page) => {
                    const Icon = page.icon;
                    const path = `/settings/${page.id}`;
                    return (
                      <SidebarMenuItem>
                        <SidebarMenuLink
                          class="md:min-h-9"
                          href={path}
                          current={
                            location.pathname === path ||
                            location.pathname.startsWith(`${path}/`)
                          }
                        >
                          <Icon aria-hidden="true" />
                          <SidebarLabel>{page.label}</SidebarLabel>
                        </SidebarMenuLink>
                      </SidebarMenuItem>
                    );
                  }}
                </For>
              </SidebarMenu>
            </SidebarGroup>
          )}
        </For>
      </SidebarContent>
      <SidebarFooter>
        <UserMenu />
      </SidebarFooter>
    </Sidebar>
  );
}
