import {
  ArrowLeft,
  Bot,
  Building2,
  ChartColumn,
  CreditCard,
  KeyRound,
  Plug,
  SlidersHorizontal,
  UserRound,
} from "@lucide/solid";
import { useLocation } from "@solidjs/router";
import { For } from "solid-js";

import { AppSidebar, AppSidebarLink } from "#/components/sidebar/app-sidebar";
import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarList,
} from "#/components/sidebar/sidebar-parts";
import { UserMenu } from "#/features/settings/user-menu";

const settingsPages = [
  {
    id: "preferences",
    label: "Preferences",
    icon: SlidersHorizontal,
  },
  {
    id: "account",
    label: "Account",
    icon: UserRound,
  },
  {
    id: "billing",
    label: "Billing",
    icon: CreditCard,
  },
  {
    id: "usage",
    label: "Usage",
    icon: ChartColumn,
  },
  {
    id: "compile-keys",
    label: "Compile keys",
    icon: KeyRound,
  },
  {
    id: "ai",
    label: "AI",
    icon: Bot,
  },
  {
    id: "connections",
    label: "Connections",
    icon: Plug,
  },
  {
    id: "organizations",
    label: "Organizations",
    icon: Building2,
  },
] as const;

export function SettingsSidebar() {
  const location = useLocation();

  return (
    <AppSidebar label="Settings" footer={<UserMenu />}>
      <SidebarList>
        <AppSidebarLink href="/projects" label="Projects">
          <ArrowLeft aria-hidden="true" />
        </AppSidebarLink>
      </SidebarList>
      <SidebarGroup value="settings">
        <SidebarGroupLabel>Settings</SidebarGroupLabel>
        <SidebarList>
          <For each={settingsPages}>
            {(page) => {
              const Icon = page.icon;
              return (
                <AppSidebarLink
                  href={`/settings/${page.id}`}
                  label={page.label}
                  current={location.pathname.startsWith(`/settings/${page.id}`)}
                >
                  <Icon aria-hidden="true" />
                </AppSidebarLink>
              );
            }}
          </For>
        </SidebarList>
      </SidebarGroup>
    </AppSidebar>
  );
}
