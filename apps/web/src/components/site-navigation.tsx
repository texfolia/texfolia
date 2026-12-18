import {
  ArrowUpRight,
  BookOpen,
  Bot,
  Code2,
  Cpu,
  FileCode2,
  FileChartColumn,
  GitBranch,
  Microscope,
  Plug,
  Presentation,
  Terminal,
} from "@lucide/solid";
import { DialogClose } from "@ui-sdk/solid/dialog";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuLinkIcon,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
} from "@ui-sdk/solid/navigation-menu";
import { Separator } from "@ui-sdk/solid/separator";
import { For, Show } from "solid-js";

import navigation from "./site-navigation.module.css";

const productLinks = [
  {
    href: "/#workspace",
    title: "Editor",
    detail: "Write with a live PDF preview.",
    icon: FileCode2,
  },
  {
    href: "/#agent",
    title: "Agent",
    detail: "Find citations and review edits.",
    icon: Bot,
  },
  {
    href: "/#collaboration",
    title: "Git",
    detail: "Sync with GitHub or GitLab.",
    icon: GitBranch,
  },
  {
    href: "/#compiler",
    title: "Compiler",
    detail: "Build PDFs with TeX Live.",
    icon: Cpu,
  },
] as const;

const useCaseLinks = [
  {
    href: "/#agent",
    title: "Research",
    detail: "Check citations and review changes to a paper.",
    icon: Microscope,
  },
  {
    href: "/#collaboration",
    title: "Reports",
    detail: "Draft a report with your team and track revisions.",
    icon: FileChartColumn,
  },
  {
    href: "/#compiler",
    title: "Presentations",
    detail: "Build slides and preview the PDF as you work.",
    icon: Presentation,
  },
] as const;

const resourceLinks = [
  {
    href: "https://docs.texfolia.com/",
    title: "Docs",
    detail: "Guides for writing, reviewing, and publishing papers.",
    icon: BookOpen,
  },
  {
    href: "/#developers",
    title: "CLI & formatter",
    detail: "Rust linter and formatter for terminals and CI checks.",
    icon: Terminal,
  },
  {
    href: "https://docs.texfolia.com/developers/lsp/",
    title: "Language server",
    detail: "Diagnostics, outline, and completions in Zed and VS Code.",
    icon: Code2,
  },
  {
    href: "https://docs.texfolia.com/developers/compile-api/",
    title: "Compile API",
    detail: "POST projects from CI and receive PDFs or TeX logs.",
    icon: Cpu,
  },
  {
    href: "https://docs.texfolia.com/mcp/",
    title: "MCP server",
    detail: "Connect Claude, Cursor, or Codex to your manuscripts.",
    icon: Plug,
  },
] as const;

const groups = [
  { label: "Product", links: productLinks },
  { label: "Use cases", links: useCaseLinks },
  { label: "Resources", links: resourceLinks },
] as const;

export function DesktopNavigation(props: { isPricing: boolean }) {
  return (
    <NavigationMenu
      aria-label="Main"
      class={[navigation.navigation, "hidden sm:flex"]}
    >
      <NavigationMenuList>
        <For each={groups}>
          {(group) => (
            <NavigationMenuItem value={group.label}>
              <NavigationMenuTrigger>{group.label}</NavigationMenuTrigger>
              <NavigationMenuContent keepMounted>
                <ul class={navigation.navGridWide}>
                  <For each={group.links}>
                    {(item) => {
                      const Icon = item.icon;
                      return (
                        <li>
                          <NavigationMenuLink
                            href={item.href}
                            class={navigation.navCardLink}
                          >
                            <NavigationMenuLinkIcon
                              class={navigation.navCardIcon}
                            >
                              <Icon aria-hidden="true" />
                            </NavigationMenuLinkIcon>
                            <span class="min-w-0">
                              <span class="text-foreground block text-base leading-6 font-medium">
                                {item.title}
                              </span>
                              <span class="text-muted-foreground mt-1 block text-sm leading-5">
                                {item.detail}
                              </span>
                            </span>
                          </NavigationMenuLink>
                        </li>
                      );
                    }}
                  </For>
                </ul>
              </NavigationMenuContent>
            </NavigationMenuItem>
          )}
        </For>
        <NavigationMenuItem>
          <NavigationMenuLink href="/pricing" current={props.isPricing}>
            Pricing
          </NavigationMenuLink>
        </NavigationMenuItem>
      </NavigationMenuList>
      <NavigationMenuViewport
        align="end"
        sideOffset={10}
        collisionPadding={12}
      />
    </NavigationMenu>
  );
}

export function MobileNavigation(props: { isPricing: boolean }) {
  return (
    <nav
      aria-label="Mobile"
      class="flex flex-1 flex-col gap-4 overflow-y-auto px-5 pt-2 pb-6"
    >
      <For each={groups}>
        {(group) => (
          <>
            <div class="grid gap-0.5">
              <span class="text-muted-foreground px-2 pb-1 text-sm font-medium">
                {group.label}
              </span>
              <For each={group.links}>
                {(item) => (
                  <DialogClose
                    render={(closeProps) => (
                      <a
                        {...closeProps}
                        href={item.href}
                        class={navigation.mobileMenuLink}
                      >
                        <span>{item.title}</span>
                        <Show when={item.href.startsWith("https:")}>
                          <ArrowUpRight
                            class="text-muted-foreground size-4"
                            strokeWidth={1.75}
                            aria-hidden="true"
                          />
                        </Show>
                      </a>
                    )}
                  />
                )}
              </For>
            </div>
            <Separator decorative />
          </>
        )}
      </For>
      <DialogClose
        render={(closeProps) => (
          <a
            {...closeProps}
            href="/pricing"
            aria-current={props.isPricing ? "page" : undefined}
            class={navigation.mobileMenuLink}
          >
            <span>Pricing</span>
          </a>
        )}
      />
    </nav>
  );
}
