import { IconChevronsUp, IconLogout } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@texfolia/ui/components/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@texfolia/ui/components/dropdown-menu";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@texfolia/ui/components/sidebar";
import { useState } from "react";

import { ConfirmAlert } from "#/components/confirm-dialog";
import { authClient } from "#/features/auth/auth-client";
import {
  clearCollaborationCaches,
  stopDocumentCaching,
} from "#/lib/collaboration/cache";
import { closeAccountSettings } from "#/lib/settings/account-settings.browser";
import { settingsLinks } from "#/lib/settings/settings-navigation";

import { initials } from "./project-columns";

export function ProjectAccountMenu({
  user,
}: {
  user: { id: string; name: string; email: string; image?: string | null };
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<SidebarMenuButton size="lg" />}
              aria-label="Account menu"
            >
              <Avatar>
                <AvatarImage src={user.image ?? undefined} alt="" />
                <AvatarFallback>{initials(user.name)}</AvatarFallback>
              </Avatar>
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate font-medium">{user.name}</span>
                <span className="text-muted-foreground block truncate text-xs">
                  {user.email}
                </span>
              </span>
              <IconChevronsUp />
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="min-w-56">
              <DropdownMenuGroup>
                <DropdownMenuLabel>My account</DropdownMenuLabel>
                {settingsLinks.map(({ to, label, icon: Icon }) => (
                  <DropdownMenuItem key={to} render={<Link to={to} />}>
                    <Icon />
                    {label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  setError("");
                  setConfirming(true);
                }}
              >
                <IconLogout />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
      <ConfirmAlert
        open={confirming}
        onOpenChange={setConfirming}
        title="Sign out of Texfolia?"
        description="Signing out removes local document copies and resets your workspace layouts in this browser, including any edits that have not synced. Cancel and reconnect to save those edits first. Saved projects will be available when you sign back in."
        error={error}
        pending={pending}
        variant="default"
        action="Sign out"
        pendingAction="Signing out…"
        onConfirm={async () => {
          if (pending) return;
          setPending(true);
          setError("");
          try {
            const { error } = await authClient.signOut();
            if (error) throw new Error("Could not sign out. Try again.");
            stopDocumentCaching();
            // This tab's settings documents close before their caches are
            // deleted, or deleting them would start a second navigation.
            closeAccountSettings(user.id);
            await clearCollaborationCaches(user.id);
            window.location.assign("/");
          } catch (cause) {
            setError(
              cause instanceof Error
                ? cause.message
                : "Could not sign out. Try again.",
            );
            setPending(false);
          }
        }}
      />
    </>
  );
}
