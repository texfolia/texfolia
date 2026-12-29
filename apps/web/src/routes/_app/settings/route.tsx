import {
  createFileRoute,
  Link,
  linkOptions,
  Outlet,
} from "@tanstack/react-router";
import {
  Bot,
  Building2,
  ChartColumn,
  CodeXml,
  CreditCard,
  Palette,
  Play,
  Plug,
  Search,
  SpellCheck,
  UserRound,
} from "lucide-react";
import { useState } from "react";

import { MobileNavTrigger } from "#lib/components/app-shell.tsx";
import { Input } from "#lib/components/ui/input.tsx";

export const Route = createFileRoute("/_app/settings")({
  component: SettingsLayout,
});

const groups = [
  {
    label: "Personal",
    pages: [
      {
        label: "Account",
        keywords: "name email profile avatar delete",
        icon: UserRound,
        link: linkOptions({ to: "/settings/account" }),
      },
      {
        label: "Connections",
        keywords: "oauth github gitlab google microsoft mcp apps",
        icon: Plug,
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
        icon: CodeXml,
        link: linkOptions({
          to: "/settings/preferences",
          activeOptions: { explicitUndefined: true },
          search: { section: undefined },
        }),
      },
      {
        label: "Appearance",
        keywords: "theme dark light system colors",
        icon: Palette,
        link: linkOptions({ to: "/settings/appearance" }),
      },
      {
        label: "Compile",
        keywords: "engine pdflatex xelatex lualatex tectonic auto compile",
        icon: Play,
        link: linkOptions({
          to: "/settings/preferences",
          search: { section: "compile" },
        }),
      },
      {
        label: "Spelling and grammar",
        keywords: "spell check grammar dictionary harper language",
        icon: SpellCheck,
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
        icon: Building2,
        link: linkOptions({ to: "/settings/organizations" }),
      },
      {
        label: "Billing",
        keywords: "plan pro team stripe subscription credits top up refill",
        icon: CreditCard,
        link: linkOptions({ to: "/settings/billing" }),
      },
      {
        label: "Usage",
        keywords: "credits spend runs csv export analytics",
        icon: ChartColumn,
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
        icon: Bot,
        link: linkOptions({ to: "/settings/ai" }),
      },
    ],
  },
];

function SettingsLayout() {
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
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="border-border bg-sidebar flex h-11 shrink-0 items-center gap-2 border-b px-3 md:hidden">
        <MobileNavTrigger />
        <span className="text-sm font-semibold">Settings</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav
          aria-label="Settings"
          className="border-border flex shrink-0 flex-col gap-3 border-b p-3 md:w-56 md:overflow-y-auto md:border-e md:border-b-0 md:p-4"
        >
          <Input
            size="sm"
            type="search"
            clearable
            value={search}
            onValueChange={setSearch}
            aria-label="Search settings"
            placeholder="Search settings…"
            leading={<Search aria-hidden="true" />}
          />
          {visible.length === 0 ? (
            <p className="text-muted-foreground px-1 text-xs">
              No settings match.
            </p>
          ) : (
            <div className="flex gap-2 overflow-x-auto md:flex-col md:gap-4 md:overflow-x-visible">
              {visible.map((group) => (
                <div
                  key={group.label}
                  className="flex shrink-0 flex-col gap-1 md:shrink"
                >
                  <div className="text-muted-foreground hidden px-2 text-[0.6875rem] font-medium tracking-wider uppercase md:block">
                    {group.label}
                  </div>
                  <ul className="flex gap-1 md:flex-col">
                    {group.pages.map(({ label, icon: Icon, link }) => (
                      <li key={label}>
                        <Link
                          {...link}
                          className="text-muted-foreground hover:bg-accent/50 hover:text-foreground data-[status=active]:bg-accent data-[status=active]:text-accent-foreground flex items-center gap-2 rounded-md px-2 py-1.5 text-[0.8125rem] whitespace-nowrap transition-colors data-[status=active]:font-medium"
                        >
                          <Icon
                            aria-hidden="true"
                            className="size-4 shrink-0"
                          />
                          {/* As wide as the medium weight it has when active. */}
                          <span
                            data-label={label}
                            className="grid after:invisible after:h-0 after:overflow-hidden after:font-medium after:content-[attr(data-label)]"
                          >
                            {label}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </nav>
        <main className="min-h-0 flex-1 overflow-y-auto px-5 py-6 md:px-10 md:py-9">
          <div className="mx-auto w-full max-w-3xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
