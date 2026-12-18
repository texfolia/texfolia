import {
  ChevronsUpDown,
  CreditCard,
  LogOut,
  Settings,
  UserRound,
} from "@lucide/solid";
import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/solid/avatar";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import { createMemo, For, Loading, Show } from "solid-js";

import { SidebarLabel, useSidebarHold } from "~/components/ui/sidebar";
import {
  clearCollaborationCaches,
  stopDocumentCaching,
} from "~/data/collaboration/cache";
import { loadSettingsUser } from "~/data/settings/session";
import { authClient } from "~/lib/auth/client";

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
    <Loading fallback={<div class="h-12" />}>
      <Menu
        onOpenChange={(open) => hold(open)}
        onAction={(value) =>
          value === "sign-out" ? signOut(user().id) : undefined
        }
      >
        <MenuTrigger class="text-foreground hover:bg-background/70 data-open:bg-background flex h-12 w-full justify-start gap-2 overflow-hidden rounded-md border-0 bg-transparent px-2 text-left font-normal in-data-collapsed:size-10 in-data-collapsed:justify-center in-data-collapsed:p-0">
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
