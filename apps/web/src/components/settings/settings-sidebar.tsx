import {
  ArrowLeft,
  Bot,
  Building2,
  ChartColumn,
  CodeXml,
  CreditCard,
  KeyRound,
  Palette,
  Play,
  Plug,
  Search,
  SpellCheck,
  UserRound,
  X,
} from "@lucide/solid";
import { useLocation } from "@solidjs/router";
import { InputClear, InputGroup } from "@ui-sdk/solid/input";
import { createSignal, For, Show } from "solid-js";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInput,
  SidebarLabel,
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuLink,
  SidebarSeparator,
} from "~/components/ui/sidebar";
import { UserMenu } from "~/components/workspace/user-menu";
import { searchSettings } from "~/lib/settings/settings-catalog";

const groups = [
  {
    label: "Personal",
    pages: [
      { id: "account", label: "Account", icon: UserRound },
      { id: "connections", label: "Connections", icon: Plug },
    ],
  },
  {
    label: "App",
    pages: [
      { id: "preferences", label: "Editor", icon: CodeXml },
      { id: "appearance", label: "Appearance", icon: Palette },
      { id: "preferences?section=compile", label: "Compile", icon: Play },
      {
        id: "preferences?section=spelling",
        label: "Spelling and grammar",
        icon: SpellCheck,
      },
    ],
  },
  {
    label: "Workspace",
    pages: [
      { id: "organizations", label: "Organizations", icon: Building2 },
      { id: "billing", label: "Billing", icon: CreditCard },
      { id: "usage", label: "Usage", icon: ChartColumn },
    ],
  },
  {
    label: "Tools",
    pages: [
      { id: "compile-keys", label: "Compile keys", icon: KeyRound },
      { id: "ai", label: "AI", icon: Bot },
    ],
  },
];

export function preferenceSection(search: string) {
  const section = new URLSearchParams(search).get("section");
  return section === "compile" || section === "spelling" ? section : "editor";
}

function preferencePath(search: string) {
  const section = preferenceSection(search);
  return section === "editor"
    ? "preferences"
    : `preferences?section=${section}`;
}

export function SettingsSidebar() {
  const location = useLocation();
  const [query, setQuery] = createSignal("");
  const matches = () =>
    searchSettings("user", query()).map(({ section }) => section.title);
  const visible = () =>
    groups
      .map((group) => ({
        ...group,
        pages: group.pages.filter(
          (page) =>
            page.label.toLowerCase().includes(query().trim().toLowerCase()) ||
            matches().includes(page.label),
        ),
      }))
      .filter((group) => group.pages.length);
  const active = () =>
    location.pathname === "/settings/preferences"
      ? `/settings/${preferencePath(location.search)}`
      : location.pathname;
  return (
    <Sidebar>
      <SidebarHeader>
        <SidebarMenuLink href="/projects">
          <ArrowLeft aria-hidden="true" class="rtl:rotate-180" />
          <SidebarLabel>Back to projects</SidebarLabel>
        </SidebarMenuLink>
        <InputGroup class="mt-3 rounded-full">
          <Search aria-hidden="true" class="text-muted-foreground size-4" />
          <SidebarInput
            type="search"
            aria-label="Search settings"
            placeholder="Search"
            value={query()}
            onValueChange={setQuery}
          />
          <InputClear aria-label="Clear search">
            <X aria-hidden="true" />
          </InputClear>
        </InputGroup>
      </SidebarHeader>
      <SidebarSeparator />
      <SidebarContent>
        <Show when={!visible().length}>
          <p class="text-muted-foreground px-2 text-sm">No settings match.</p>
        </Show>
        <For each={visible()}>
          {(group) => (
            <SidebarGroup value={group.label}>
              <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <For each={group.pages}>
                    {(page) => {
                      const Icon = page.icon;
                      const path = `/settings/${page.id}`;
                      return (
                        <SidebarMenuItem>
                          <SidebarMenuLink
                            href={path}
                            current={
                              active() === path ||
                              location.pathname.startsWith(`${path}/`)
                            }
                          >
                            <Icon aria-hidden="true" />
                            <SidebarLabel>{page.label}</SidebarLabel>
                          </SidebarMenuLink>
                        </SidebarMenuItem>
                      );
                    }}
                  </For>
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          )}
        </For>
      </SidebarContent>
      <SidebarSeparator />
      <SidebarFooter>
        <UserMenu />
      </SidebarFooter>
    </Sidebar>
  );
}
