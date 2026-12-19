import { ArrowRight, ArrowUpRight, ChevronsUpDown } from "@lucide/solid";
import { DialogClose } from "@ui-sdk/solid/dialog";
import { Separator } from "@ui-sdk/solid/separator";
import { For, Show } from "solid-js";

import {
  createNavigationMenuController,
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuIndicator,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
} from "~/components/ui/navigation-menu";

import navigation from "./site-navigation.module.css";

type NavItem = {
  readonly href: string;
  readonly title: string;
  readonly detail: string;
};

type NavSection = {
  readonly heading?: string;
  readonly items: readonly NavItem[];
};

type NavGroup = {
  readonly label: string;
  readonly width: "wide" | "triple";
  readonly sections: readonly NavSection[];
  readonly footer: {
    readonly note: string;
    readonly label: string;
    readonly href: string;
  };
  readonly links: readonly NavItem[];
};

const productWorkspaceLinks: readonly NavItem[] = [
  {
    href: "/editor",
    title: "Editor",
    detail: "Write with a live PDF preview.",
  },
  {
    href: "/agent",
    title: "Agent",
    detail: "Find citations and review edits.",
  },
  {
    href: "/collaboration",
    title: "Collaboration",
    detail: "Co-edit live and review suggestions.",
  },
  {
    href: "/git",
    title: "Git",
    detail: "Sync with GitHub or GitLab.",
  },
];

const productPlatformLinks: readonly NavItem[] = [
  {
    href: "/mcp-server",
    title: "MCP server",
    detail: "Connect Claude, Cursor, or Codex to your manuscripts.",
  },
  {
    href: "/compile-api",
    title: "Compile API",
    detail: "POST projects from CI and receive PDFs or TeX logs.",
  },
];

const productLinks: readonly NavItem[] = [
  ...productWorkspaceLinks,
  ...productPlatformLinks,
];

const useCaseRoleLinks: readonly NavItem[] = [
  {
    href: "/research",
    title: "Research",
    detail: "Check citations and review changes to a paper.",
  },
  {
    href: "/students",
    title: "Students",
    detail: "Write coursework, lab reports, and theses in any browser.",
  },
  {
    href: "/teams",
    title: "Labs & teams",
    detail: "Share compile hours, templates, and drafts across your group.",
  },
];

const useCaseFormatLinks: readonly NavItem[] = [
  {
    href: "/reports",
    title: "Reports",
    detail: "Draft a report with your team and track revisions.",
  },
  {
    href: "/presentations",
    title: "Presentations",
    detail: "Build slides and preview the PDF as you work.",
  },
  {
    href: "/theses",
    title: "Books & theses",
    detail: "Organize multi-chapter manuscripts with a single bibliography.",
  },
];

const useCaseLinks: readonly NavItem[] = [
  ...useCaseRoleLinks,
  ...useCaseFormatLinks,
];

const resourceDocsLinks: readonly NavItem[] = [
  {
    href: "https://docs.texfolia.com/",
    title: "Docs",
    detail: "Guides for writing, reviewing, and publishing papers.",
  },
];

const resourcePackageLinks: readonly NavItem[] = [
  {
    href: "https://docs.texfolia.com/developers/packages/cli/",
    title: "CLI",
    detail: "Lint and format LaTeX from your terminal or CI.",
  },
  {
    href: "https://docs.texfolia.com/developers/packages/lint/",
    title: "Linter",
    detail: "Fast Rust LaTeX linter with safe and unsafe fixes.",
  },
  {
    href: "https://docs.texfolia.com/developers/packages/fmt/",
    title: "Formatter",
    detail: "Deterministic LaTeX formatter compiled to WebAssembly.",
  },
  {
    href: "https://docs.texfolia.com/developers/packages/latex/",
    title: "Parser",
    detail: "Lezer LaTeX parser, config, and shared diagnostics.",
  },
  {
    href: "https://docs.texfolia.com/developers/packages/synctex/",
    title: "SyncTeX",
    detail: "Zero-dependency source-to-PDF position mapping.",
  },
];

const resourceExtensionLinks: readonly NavItem[] = [
  {
    href: "/lsp",
    title: "Language server",
    detail: "Diagnostics, outline, and completions for editors.",
  },
  {
    href: "https://docs.texfolia.com/developers/lsp/#vs-code",
    title: "VS Code",
    detail: "Official Texfolia extension for VS Code.",
  },
  {
    href: "https://docs.texfolia.com/developers/lsp/#zed",
    title: "Zed",
    detail: "Native LaTeX language support in Zed.",
  },
  {
    href: "https://docs.texfolia.com/developers/packages/codemirror-lang-latex/",
    title: "CodeMirror LaTeX",
    detail: "LaTeX and BibTeX language support for CodeMirror 6.",
  },
];

const resourceLinks: readonly NavItem[] = [
  ...resourceDocsLinks,
  ...resourcePackageLinks,
  ...resourceExtensionLinks,
];

const groups: readonly NavGroup[] = [
  {
    label: "Product",
    width: "wide",
    sections: [
      {
        heading: "Workspace",
        items: productWorkspaceLinks,
      },
      {
        heading: "Platform",
        items: productPlatformLinks,
      },
    ],
    footer: {
      note: "Free plan with cloud TeX Live builds",
      label: "Start writing",
      href: "/projects",
    },
    links: productLinks,
  },
  {
    label: "Solutions",
    width: "wide",
    sections: [
      {
        heading: "By role",
        items: useCaseRoleLinks,
      },
      {
        heading: "By format",
        items: useCaseFormatLinks,
      },
    ],
    footer: {
      note: "Plans for individuals, students, and research groups",
      label: "Compare plans",
      href: "/pricing",
    },
    links: useCaseLinks,
  },
  {
    label: "Resources",
    width: "triple",
    sections: [
      {
        heading: "Docs",
        items: resourceDocsLinks,
      },
      {
        heading: "Packages",
        items: resourcePackageLinks,
      },
      {
        heading: "Extensions",
        items: resourceExtensionLinks,
      },
    ],
    footer: {
      note: "Open-source LaTeX parser, linter, and formatter",
      label: "GitHub",
      href: "https://github.com/texfolia/texfolia",
    },
    links: resourceLinks,
  },
];

export function DesktopNavigation(props: { isPricing: boolean }) {
  const controller = createNavigationMenuController();

  return (
    <NavigationMenu
      aria-label="Main"
      controller={controller}
      class={navigation.navigation}
    >
      <NavigationMenuList>
        <For each={groups}>
          {(group) => (
            <NavigationMenuItem value={group.label}>
              <NavigationMenuTrigger>
                <span>{group.label}</span>
                <ChevronsUpDown
                  class={navigation.triggerChevron}
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
              </NavigationMenuTrigger>
              <NavigationMenuContent keepMounted>
                <div
                  class={[
                    navigation.navPanel,
                    group.width === "triple"
                      ? navigation.navPanelTriple
                      : navigation.navPanelWide,
                  ]}
                >
                  <div class={navigation.navBody}>
                    <For each={group.sections}>
                      {(section, index) => (
                        <>
                          <Show when={index() > 0}>
                            <Separator
                              orientation="vertical"
                              decorative
                              class={navigation.navSeparator}
                            />
                          </Show>
                          <div class={navigation.navSection}>
                            <Show when={section.heading}>
                              {(heading) => (
                                <p class={navigation.navSectionHeading}>
                                  {heading()}
                                </p>
                              )}
                            </Show>
                            <ul class={navigation.navColumn}>
                              <For each={section.items}>
                                {(item) => (
                                  <li>
                                    <NavigationMenuLink
                                      href={item.href}
                                      class={navigation.navLink}
                                    >
                                      <span class="text-foreground block text-sm leading-5 font-medium">
                                        {item.title}
                                      </span>
                                      <span class="text-muted-foreground mt-0.5 block text-[0.8125rem] leading-[1.45]">
                                        {item.detail}
                                      </span>
                                    </NavigationMenuLink>
                                  </li>
                                )}
                              </For>
                            </ul>
                          </div>
                        </>
                      )}
                    </For>
                  </div>

                  <div class={navigation.navFooter}>
                    <span class={navigation.navFooterNote}>
                      {group.footer.note}
                    </span>
                    <NavigationMenuLink
                      href={group.footer.href}
                      class={navigation.navFooterLink}
                    >
                      <span>{group.footer.label}</span>
                      <Show
                        when={group.footer.href.startsWith("https:")}
                        fallback={
                          <ArrowRight class="size-3.5" aria-hidden="true" />
                        }
                      >
                        <ArrowUpRight class="size-3.5" aria-hidden="true" />
                      </Show>
                    </NavigationMenuLink>
                  </div>
                </div>
              </NavigationMenuContent>
            </NavigationMenuItem>
          )}
        </For>
        <NavigationMenuItem>
          <NavigationMenuLink
            href="/pricing"
            current={props.isPricing}
            onPointerEnter={() => controller.close()}
          >
            Pricing
          </NavigationMenuLink>
        </NavigationMenuItem>
      </NavigationMenuList>
      <NavigationMenuIndicator followHover />
      <NavigationMenuViewport
        side="bottom"
        align="center"
        sideOffset={8}
        collisionPadding={16}
        anchor="#site-header"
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
