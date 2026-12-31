import {
  Delete02Icon,
  FolderLibraryIcon,
  Settings01Icon,
} from "@hugeicons/core-free-icons";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";

import { Icon } from "#components/ui/icon.tsx";
import { initialsOf } from "#lib/initials.ts";
import { navigationQuery } from "#lib/projects/projects.functions.ts";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";
import type { UsageMeterSummary } from "#lib/usage-summary.ts";

import { LogoMark } from "./logo-mark.tsx";
import { PathLink } from "./path-link.tsx";
import { SidebarLink } from "./sidebar-link.tsx";
import { Avatar, AvatarFallback } from "./ui/avatar.tsx";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  useSidebar,
} from "./ui/sidebar.tsx";
import { UsageBar } from "./usage-bar.tsx";

export function ProjectsSidebar() {
  const { recentProjects, usageMeters } =
    useSuspenseQuery(navigationQuery).data;
  const { user } = useSuspenseQuery(viewerQuery).data;
  const userName = user?.name || user?.email || "";
  const trashed = useLocation({
    select: ({ search }) => "view" in search && search.view === "trash",
  });

  return (
    <Sidebar variant="inset" title="Projects navigation">
      <nav aria-label="Projects" className="contents">
        <SidebarHeader>
          <SidebarMenu>
            <SidebarLink link={<Link to="/projects" />}>
              <LogoMark />
              <span className="font-semibold tracking-tight">Texfolia</span>
            </SidebarLink>
          </SidebarMenu>
        </SidebarHeader>

        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupLabel>Workspace</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarLink link={<Link to="/projects" />} isActive={!trashed}>
                  <Icon icon={FolderLibraryIcon} />
                  <span>All projects</span>
                </SidebarLink>
                <SidebarLink
                  link={<Link to="/projects" search={{ view: "trash" }} />}
                  isActive={trashed}
                >
                  <Icon icon={Delete02Icon} />
                  <span>Trash</span>
                </SidebarLink>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          {recentProjects.length > 0 && (
            <SidebarGroup>
              <SidebarGroupLabel>Recent</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {recentProjects.map(({ id, name }) => (
                    <SidebarLink
                      key={id}
                      link={
                        <Link
                          to="/project/$projectId"
                          params={{ projectId: id }}
                        />
                      }
                    >
                      <span>{name}</span>
                    </SidebarLink>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}
        </SidebarContent>

        <SidebarFooter>
          <UsageMeters meters={usageMeters} />
          <SidebarMenu>
            <SidebarLink link={<Link to="/settings/account" />}>
              <Icon icon={Settings01Icon} />
              <span>Settings</span>
            </SidebarLink>
            <SidebarLink link={<Link to="/settings/account" />}>
              <Avatar className="size-4">
                <AvatarFallback className="text-[0.5rem]">
                  {initialsOf(userName)}
                </AvatarFallback>
              </Avatar>
              <span>{userName}</span>
            </SidebarLink>
          </SidebarMenu>
        </SidebarFooter>
      </nav>
    </Sidebar>
  );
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
        {meters.map((meter) => (
          <PathLink
            key={meter.id}
            href={meter.href}
            className="hover:bg-accent/70 focus-visible:ring-ring/50 group flex flex-col gap-1 rounded-lg px-1.5 py-1 transition-colors outline-none focus-visible:ring-2"
            aria-label={`${meter.label}: ${meter.detail} (${meter.percent}%)`}
            onClick={onNavigate}
          >
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-foreground font-medium">{meter.label}</span>
              <span className="text-muted-foreground text-xs tabular-nums">
                {meter.usedLabel}{" "}
                <span className="opacity-60">/ {meter.limitLabel}</span>
              </span>
            </div>
            <UsageBar percent={meter.percent} />
          </PathLink>
        ))}
      </div>
    </section>
  );
}
