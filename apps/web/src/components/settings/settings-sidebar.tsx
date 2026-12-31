import {
  Analytics01Icon,
  ArrowLeft02Icon,
  Building03Icon,
  CreditCardIcon,
  PaintBoardIcon,
  PlayIcon,
  Plug01Icon,
  SourceCodeIcon,
  SparklesIcon,
  SpellCheckIcon,
  UserIcon,
} from "@hugeicons/core-free-icons";
import { Link, linkOptions } from "@tanstack/react-router";
import { useState } from "react";

import { SearchInput } from "#components/search-input.tsx";
import { SidebarLink } from "#components/sidebar-link.tsx";
import { Icon } from "#components/ui/icon.tsx";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
} from "#components/ui/sidebar.tsx";

const groups = [
  {
    label: "Personal",
    pages: [
      {
        label: "Account",
        keywords: "name email profile avatar delete",
        icon: UserIcon,
        link: linkOptions({ to: "/settings/account" }),
      },
      {
        label: "Connections",
        keywords: "oauth github gitlab google microsoft mcp apps",
        icon: Plug01Icon,
        link: linkOptions({ to: "/settings/connections" }),
      },
    ],
  },
  {
    label: "App",
    pages: [
      {
        label: "Editor",
        keywords: "vim keymap font size wrap lint delay",
        icon: SourceCodeIcon,
        link: linkOptions({
          to: "/settings/preferences",
          activeOptions: { explicitUndefined: true },
          search: { section: undefined },
        }),
      },
      {
        label: "Appearance",
        keywords: "theme dark light system colors",
        icon: PaintBoardIcon,
        link: linkOptions({ to: "/settings/appearance" }),
      },
      {
        label: "Compile",
        keywords: "engine pdflatex xelatex lualatex tectonic auto compile",
        icon: PlayIcon,
        link: linkOptions({
          to: "/settings/preferences",
          search: { section: "compile" },
        }),
      },
      {
        label: "Spelling and grammar",
        keywords: "spell check grammar dictionary harper language",
        icon: SpellCheckIcon,
        link: linkOptions({
          to: "/settings/preferences",
          search: { section: "spelling" },
        }),
      },
    ],
  },
  {
    label: "Workspace",
    pages: [
      {
        label: "Organizations",
        keywords: "org team members invitations roles",
        icon: Building03Icon,
        link: linkOptions({ to: "/settings/organizations" }),
      },
      {
        label: "Billing",
        keywords: "plan pro team stripe subscription credits top up refill",
        icon: CreditCardIcon,
        link: linkOptions({ to: "/settings/billing" }),
      },
      {
        label: "Usage",
        keywords: "ai compile storage limits spend csv export",
        icon: Analytics01Icon,
        link: linkOptions({ to: "/settings/usage" }),
      },
    ],
  },
  {
    label: "Tools",
    pages: [
      {
        label: "AI",
        keywords: "model claude gpt gemini agent default",
        icon: SparklesIcon,
        link: linkOptions({ to: "/settings/ai" }),
      },
    ],
  },
];

export function SettingsSidebar() {
  return (
    <Sidebar variant="inset" title="Settings navigation">
      <SettingsNavigation />
    </Sidebar>
  );
}

/** Apart from its sidebar, so that a drawer opens with an empty search. */
function SettingsNavigation() {
  const [search, setSearch] = useState("");
  const query = search.trim().toLowerCase();
  const visible = groups
    .map(({ label, pages }) => ({
      label,
      pages: pages.filter(
        ({ label, keywords }) =>
          label.toLowerCase().includes(query) || keywords.includes(query),
      ),
    }))
    .filter(({ pages }) => pages.length > 0);

  return (
    <nav aria-label="Settings" className="contents">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarLink link={<Link to="/projects" />}>
            <Icon icon={ArrowLeft02Icon} />
            <span>Back to projects</span>
          </SidebarLink>
        </SidebarMenu>
        <SearchInput
          type="search"
          value={search}
          onValueChange={setSearch}
          aria-label="Search settings"
          placeholder="Search settings…"
        />
      </SidebarHeader>
      <SidebarContent>
        {visible.length === 0 && (
          <p className="text-muted-foreground px-4 py-2 text-xs">
            No settings match.
          </p>
        )}
        {visible.map((group) => (
          <SidebarGroup key={group.label}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.pages.map(({ label, icon, link }) => (
                  <SidebarLink
                    key={label}
                    link={
                      <Link {...link} activeProps={{ "data-active": "" }} />
                    }
                  >
                    <Icon icon={icon} />
                    <span>{label}</span>
                  </SidebarLink>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
    </nav>
  );
}
