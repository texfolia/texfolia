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
import { PartAttributesProvider } from "@ui-sdk/solid/primitive";
import { For, type ParentProps } from "solid-js";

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

function SettingsSidebarLink(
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

export function SettingsSidebar() {
  const location = useLocation();

  return (
    <PartAttributesProvider
      primitive={sidebar}
      attributes={(slot, partProps) => ({
        ...partProps,
        class: [classes[slot] ?? "", partProps.class],
      })}
    >
      <Sidebar aria-label="Settings">
        <SidebarContent>
          <SidebarList>
            <SettingsSidebarLink href="/projects" label="Projects">
              <ArrowLeft aria-hidden="true" />
            </SettingsSidebarLink>
          </SidebarList>
          <SidebarGroup value="settings">
            <SidebarGroupLabel>Settings</SidebarGroupLabel>
            <SidebarList>
              <For each={settingsPages}>
                {(page) => {
                  const Icon = page.icon;
                  return (
                    <SettingsSidebarLink
                      href={`/settings/${page.id}`}
                      label={page.label}
                      current={location.pathname.startsWith(
                        `/settings/${page.id}`,
                      )}
                    >
                      <Icon aria-hidden="true" />
                    </SettingsSidebarLink>
                  );
                }}
              </For>
            </SidebarList>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <UserMenu />
        </SidebarFooter>
      </Sidebar>
    </PartAttributesProvider>
  );
}
