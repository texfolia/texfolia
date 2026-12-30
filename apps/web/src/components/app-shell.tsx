import { Link, useLocation } from "@tanstack/react-router";
import { cn } from "cn";
import {
  FolderKanbanIcon,
  MenuIcon,
  SettingsIcon,
  Trash2Icon,
} from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { initialsOf } from "#lib/initials.ts";
import type { UsageMeterSummary } from "#lib/usage-summary.ts";

import { LogoMark } from "./logo-mark.tsx";
import { PathLink } from "./path-link.tsx";
import { Avatar, AvatarFallback } from "./ui/avatar.tsx";
import { Button } from "./ui/button.tsx";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from "./ui/sidebar.tsx";

/** Opens the navigation on small screens, where it is out of sight. */
export function MobileNavTrigger() {
  const { toggleSidebar } = useSidebar();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Open projects navigation"
      className="md:hidden"
      onClick={toggleSidebar}
    >
      <MenuIcon aria-hidden="true" />
    </Button>
  );
}

type NavigationProps = {
  userName: string;
  recentProjects: readonly { id: string; name: string }[];
  usageMeters: readonly UsageMeterSummary[];
};

export function AppShell({
  children,
  ...navigation
}: NavigationProps & { children: ReactNode }) {
  return (
    <SidebarProvider className="h-svh">
      <Sidebar variant="inset" title="Projects navigation">
        <Navigation {...navigation} />
      </Sidebar>
      <SidebarInset className="min-h-0 min-w-0 overflow-hidden">
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}

function Navigation({
  userName,
  recentProjects,
  usageMeters,
}: NavigationProps) {
  const { pathname, trashed } = useLocation({
    select: ({ pathname, search }) => ({
      pathname,
      trashed: "view" in search && search.view === "trash",
    }),
    structuralSharing: true,
  });
  const inProjects = pathname === "/projects";

  return (
    <nav aria-label="Projects" className="contents">
      <SidebarHeader>
        <SidebarMenu>
          <NavigationItem link={<Link to="/projects" />}>
            <LogoMark />
            <span className="font-semibold tracking-tight">Texfolia</span>
          </NavigationItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavigationItem
                link={<Link to="/projects" />}
                isActive={inProjects && !trashed}
              >
                <FolderKanbanIcon aria-hidden="true" />
                <span>All projects</span>
              </NavigationItem>
              <NavigationItem
                link={<Link to="/projects" search={{ view: "trash" }} />}
                isActive={inProjects && trashed}
              >
                <Trash2Icon aria-hidden="true" />
                <span>Trash</span>
              </NavigationItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {recentProjects.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel>Recent</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {recentProjects.map(({ id, name }) => (
                  <NavigationItem
                    key={id}
                    link={
                      <Link
                        to="/project/$projectId"
                        params={{ projectId: id }}
                      />
                    }
                  >
                    <span>{name}</span>
                  </NavigationItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>

      <SidebarFooter>
        <UsageMeters meters={usageMeters} />
        <SidebarMenu>
          <NavigationItem
            link={<Link to="/settings/account" />}
            isActive={pathname.startsWith("/settings")}
          >
            <SettingsIcon aria-hidden="true" />
            <span>Settings</span>
          </NavigationItem>
          <NavigationItem link={<Link to="/settings/account" />}>
            <Avatar className="size-4">
              <AvatarFallback className="text-[0.5rem]">
                {initialsOf(userName)}
              </AvatarFallback>
            </Avatar>
            <span>{userName}</span>
          </NavigationItem>
        </SidebarMenu>
      </SidebarFooter>
    </nav>
  );
}

function NavigationItem({
  link,
  isActive,
  children,
}: {
  link: ReactElement;
  isActive?: boolean;
  children: ReactNode;
}) {
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        render={link}
        isActive={isActive}
        onClick={() => setOpenMobile(false)}
      >
        {children}
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

const barTones = {
  destructive: "bg-destructive",
  warning: "bg-warning",
  normal: "bg-foreground/75",
};

function toneOf(percent: number) {
  if (percent >= 95) return "destructive";
  return percent >= 80 ? "warning" : "normal";
}

function UsageMeters({ meters }: { meters: readonly UsageMeterSummary[] }) {
  const { setOpenMobile } = useSidebar();
  const onNavigate = () => setOpenMobile(false);
  if (!meters.length) return null;

  return (
    <section
      aria-label="Usage limits"
      className="bg-card ring-foreground/10 flex flex-col gap-2 rounded-lg p-2.5 ring-1"
    >
      <div className="flex items-center justify-between px-1.5">
        <span className="text-muted-foreground text-xs font-medium">Usage</span>
        <Link
          to="/settings/usage"
          className="text-muted-foreground hover:text-foreground text-xs font-medium transition-colors"
          onClick={onNavigate}
        >
          Manage
        </Link>
      </div>
      <div className="flex flex-col gap-1.5">
        {meters.map((meter) => {
          const tone = toneOf(meter.percent);
          return (
            <PathLink
              key={meter.id}
              href={meter.href}
              className="hover:bg-accent/70 focus-visible:ring-ring/50 group flex flex-col gap-1 rounded-lg px-1.5 py-1 transition-colors outline-none focus-visible:ring-2"
              aria-label={`${meter.label}: ${meter.detail} (${meter.percent}%)`}
              onClick={onNavigate}
            >
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-foreground font-medium">
                  {meter.label}
                </span>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {meter.usedLabel}{" "}
                  <span className="opacity-60">/ {meter.limitLabel}</span>
                </span>
              </div>
              <div
                className="bg-muted h-1 w-full overflow-hidden rounded-full"
                aria-hidden="true"
              >
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-200",
                    barTones[tone],
                  )}
                  style={{
                    width: `${Math.max(meter.percent, meter.percent > 0 ? 4 : 0)}%`,
                  }}
                />
              </div>
            </PathLink>
          );
        })}
      </div>
    </section>
  );
}
