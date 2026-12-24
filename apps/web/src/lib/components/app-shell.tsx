import { Link, useLocation, useParams } from "@tanstack/react-router";
import { FolderKanban, Menu, Settings, Trash2 } from "lucide-react";
import {
  cloneElement,
  createContext,
  type ReactElement,
  type ReactNode,
  use,
  useCallback,
  useState,
} from "react";

import { initialsOf } from "#lib/initials.ts";
import { useMediaQuery } from "#lib/media-query.ts";
import type { UsageMeterSummary } from "#lib/usage-summary.ts";

import { LogoMark } from "./icons/logo-mark.tsx";
import * as Avatar from "./ui/avatar.tsx";
import { cn } from "./ui/cn.ts";
import * as Drawer from "./ui/drawer.tsx";
import { Separator } from "./ui/separator.tsx";
import * as Tooltip from "./ui/tooltip.tsx";
import { UsageMeters } from "./usage-meters.tsx";

import styles from "./app-shell.module.css";

const MobileNavContext = createContext<(() => void) | null>(null);

/** Opens the navigation on small screens, where it is out of sight. */
export function MobileNavTrigger() {
  const open = use(MobileNavContext);
  if (!open) return null;
  return (
    <button
      type="button"
      aria-label="Open projects navigation"
      className={cn(styles.trigger, styles.mobileOnly)}
      onClick={open}
    >
      <Menu aria-hidden="true" className={styles.triggerIcon} />
    </button>
  );
}

type SidebarProps = {
  mode: "expanded" | "rail";
  userName: string;
  recentProjects: readonly { id: string; name: string }[];
  usageMeters: readonly UsageMeterSummary[];
};

export function AppShell({
  children,
  ...sidebar
}: SidebarProps & { children: ReactNode }) {
  const [opened, setOpened] = useState(false);
  const desktop = useMediaQuery("(min-width: 48rem)");
  const open = useCallback(() => setOpened(true), []);

  return (
    <MobileNavContext value={open}>
      <div
        className={styles.provider}
        data-mode={sidebar.mode}
        data-density={sidebar.mode === "rail" ? "compact" : undefined}
      >
        <Sidebar {...sidebar} />
        <div className={styles.inset}>{children}</div>
      </div>
      <Drawer.Root
        open={opened && !desktop}
        onOpenChange={setOpened}
        side="start"
      >
        <Drawer.Backdrop />
        <Drawer.Content className={styles.drawer}>
          <Drawer.Header>
            <Drawer.Title>Projects navigation</Drawer.Title>
            <Drawer.Close aria-label="Close" />
          </Drawer.Header>
          <Drawer.Body>
            <Sidebar
              {...sidebar}
              mode="expanded"
              onNavigate={() => setOpened(false)}
            />
          </Drawer.Body>
        </Drawer.Content>
      </Drawer.Root>
    </MobileNavContext>
  );
}

function Sidebar({
  mode,
  userName,
  recentProjects,
  usageMeters,
  onNavigate,
}: SidebarProps & { onNavigate?: () => void }) {
  const { pathname, trashed } = useLocation({
    select: ({ pathname, search }) => ({
      pathname,
      trashed: "view" in search && search.view === "trash",
    }),
    structuralSharing: true,
  });
  const { projectId } = useParams({ strict: false });
  const inProjects = pathname === "/projects";
  const item = { mode, onNavigate };

  return (
    <nav
      data-slot="sidebar"
      data-mode={mode}
      aria-label={mode === "expanded" ? "Projects" : "Workspace"}
    >
      <div data-slot="sidebar-header">
        <ul data-slot="sidebar-menu">
          <SidebarItem
            {...item}
            link={<Link to="/projects" />}
            icon={<LogoMark />}
            label="Texfolia"
            labelClassName="font-semibold tracking-tight"
          />
        </ul>
      </div>

      <Separator className={styles.separator} />

      <div data-slot="sidebar-content">
        <div data-slot="sidebar-group">
          <div data-slot="sidebar-group-label">Workspace</div>
          <ul data-slot="sidebar-menu">
            <SidebarItem
              {...item}
              link={<Link to="/projects" />}
              icon={<FolderKanban aria-hidden="true" />}
              label="All projects"
              current={inProjects && !trashed}
            />
            <SidebarItem
              {...item}
              link={<Link to="/projects" search={{ view: "trash" }} />}
              icon={<Trash2 aria-hidden="true" />}
              label="Trash"
              current={inProjects && trashed}
            />
          </ul>
        </div>

        {recentProjects.length > 0 && (
          <div
            data-slot="sidebar-group"
            className={onNavigate ? undefined : styles.recentGroup}
          >
            <div data-slot="sidebar-group-label">Recent</div>
            <ul data-slot="sidebar-menu">
              {recentProjects.map(({ id, name }) => (
                <li key={id} data-slot="sidebar-item">
                  <Link
                    to="/project/$projectId"
                    params={{ projectId: id }}
                    data-slot="sidebar-link"
                    data-current={id === projectId ? "" : undefined}
                    onClick={onNavigate}
                  >
                    <span data-slot="sidebar-label">{name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div data-slot="sidebar-footer">
        <UsageMeters meters={usageMeters} mode={mode} onNavigate={onNavigate} />
        <Separator className={styles.separator} />
        <ul data-slot="sidebar-menu">
          <SidebarItem
            {...item}
            link={<Link to="/settings/account" />}
            icon={<Settings aria-hidden="true" />}
            label="Settings"
            current={pathname.startsWith("/settings")}
          />
          <SidebarItem
            {...item}
            link={<Link to="/settings/account" />}
            icon={
              <Avatar.Root size="xs">
                <Avatar.Fallback>{initialsOf(userName)}</Avatar.Fallback>
              </Avatar.Root>
            }
            label={userName}
          />
        </ul>
      </div>
    </nav>
  );
}

function SidebarItem({
  mode,
  link,
  icon,
  label,
  labelClassName,
  current = false,
  onNavigate,
}: {
  mode: SidebarProps["mode"];
  link: ReactElement;
  icon: ReactNode;
  label: string;
  labelClassName?: string;
  current?: boolean;
  onNavigate?: () => void;
}) {
  const props = {
    "data-slot": "sidebar-link",
    "data-current": current ? "" : undefined,
    onClick: onNavigate,
  };
  const content = (
    <>
      {icon}
      <span data-slot="sidebar-label" className={labelClassName}>
        {label}
      </span>
    </>
  );
  return (
    <li data-slot="sidebar-item">
      {mode === "rail" ? (
        <Tooltip.Root>
          <Tooltip.Trigger
            render={cloneElement(link, props)}
            aria-label={label}
          >
            {content}
          </Tooltip.Trigger>
          <Tooltip.Content side="right">{label}</Tooltip.Content>
        </Tooltip.Root>
      ) : (
        cloneElement(link, props, content)
      )}
    </li>
  );
}
