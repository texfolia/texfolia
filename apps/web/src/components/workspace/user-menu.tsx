import {
  ChevronsUpDown,
  CreditCard,
  LogOut,
  Settings,
  UserRound,
} from "@lucide/solid";
import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/solid/avatar";
import { createMemo, For, Loading, Show } from "solid-js";

import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  SidebarLabel,
  SidebarMenuSkeleton,
  useSidebarHold,
} from "~/components/ui/sidebar";
import { loadSettingsUser } from "~/data/session";
import { authClient } from "~/lib/auth/client";
import {
  clearCollaborationCaches,
  stopDocumentCaching,
} from "~/lib/collaboration/cache";

const links = [
  { href: "/settings/account", label: "Account", icon: UserRound },
  { href: "/settings/preferences", label: "Settings", icon: Settings },
  { href: "/settings/billing", label: "Billing", icon: CreditCard },
] as const;

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

async function signOut(userId: string) {
  stopDocumentCaching();
  const { error } = await authClient.signOut();
  if (error) throw new Error(error.message ?? "Could not sign out.");
  await clearCollaborationCaches(userId).catch(() => undefined);
  window.location.assign("/login");
}

export function UserMenu() {
  const hold = useSidebarHold();
  const user = createMemo(() => loadSettingsUser("/projects"));

  return (
    <Loading fallback={<SidebarMenuSkeleton account />}>
      <Menu
        onOpenChange={(open) => hold(open)}
        onAction={(value) =>
          value === "sign-out" ? signOut(user().id) : undefined
        }
      >
        <MenuTrigger data-sidebar="menu-button" data-size="lg">
          <Avatar class="bg-foreground/10 size-8 shrink-0 rounded-full">
            <Show when={user().image}>
              {(src) => <AvatarImage src={src()} alt="" />}
            </Show>
            <AvatarFallback>
              <span aria-hidden="true">
                {initials(user().name.trim() || user().email)}
              </span>
            </AvatarFallback>
          </Avatar>
          <SidebarLabel class="grid min-w-0 flex-1 gap-0.5 leading-tight">
            <span class="truncate text-sm font-medium">
              {user().name.trim() || "My account"}
            </span>
            <span class="text-muted-foreground truncate text-xs">
              {user().email}
            </span>
          </SidebarLabel>
          <ChevronsUpDown
            class="text-muted-foreground size-4 shrink-0 in-data-collapsed:hidden"
            aria-hidden="true"
          />
        </MenuTrigger>
        <MenuContent side="right" align="end" sideOffset={8} class="min-w-56">
          <MenuGroup>
            <MenuGroupLabel class="truncate">{user().email}</MenuGroupLabel>
            <For each={links}>
              {(link) => {
                const Icon = link.icon;
                return (
                  <MenuItem
                    render={(itemProps) => (
                      <a {...itemProps} href={link.href}>
                        {itemProps.children}
                      </a>
                    )}
                  >
                    <MenuItemIcon>
                      <Icon aria-hidden="true" />
                    </MenuItemIcon>
                    {link.label}
                  </MenuItem>
                );
              }}
            </For>
          </MenuGroup>
          <MenuSeparator />
          <MenuItem value="sign-out">
            <MenuItemIcon>
              <LogOut aria-hidden="true" />
            </MenuItemIcon>
            Sign out
          </MenuItem>
        </MenuContent>
      </Menu>
    </Loading>
  );
}
