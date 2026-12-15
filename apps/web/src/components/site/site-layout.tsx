import { ArrowUpRight, ChevronDown, Menu } from "@lucide/solid";
import { useLocation, useNavigate } from "@solidjs/router";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
} from "@ui-sdk/solid/navigation-menu";
import { createMemo, For, type ParentProps } from "solid-js";

import { Button } from "~/components/ui/button";
import { LogoMark } from "~/components/ui/logo";
import { loadAccountId } from "~/data/auth/flows";

import marketing from "~/styles/marketing.module.css";

export function Wordmark() {
  return (
    <a
      class="inline-flex items-center gap-2.5 text-[1.1875rem] font-[580] tracking-[-0.03em]"
      href="/"
    >
      <LogoMark class="size-7 md:size-[30px]" />
      Texfolia
    </a>
  );
}

const products = [
  {
    href: "/#editor",
    title: "Editor",
    detail: "Write together and preview the PDF.",
  },
  {
    href: "/#language-tools",
    title: "Language tools",
    detail: "Lint and format LaTeX as you type.",
  },
  {
    href: "/#compile-api",
    title: "Compile API",
    detail: "Build PDFs from your application.",
  },
];

function SiteNavigation() {
  const location = useLocation();
  const pricing = () => location.pathname === "/pricing";
  return (
    <NavigationMenu aria-label="Main" class={marketing.navigation}>
      <NavigationMenuList>
        <NavigationMenuItem value="product">
          <NavigationMenuTrigger>
            <span class="hidden sm:inline">Product</span>
            <ChevronDown
              class="hidden size-3.5 sm:block"
              strokeWidth={1.8}
              aria-hidden="true"
            />
            <span class="sr-only sm:hidden">Navigation menu</span>
            <Menu
              class="size-5 sm:hidden"
              strokeWidth={1.8}
              aria-hidden="true"
            />
          </NavigationMenuTrigger>
          <NavigationMenuContent keepMounted>
            <ul>
              <For each={products}>
                {(product) => (
                  <li>
                    <NavigationMenuLink href={product.href} target="_self">
                      <span>{product.title}</span>
                      <span>{product.detail}</span>
                    </NavigationMenuLink>
                  </li>
                )}
              </For>
              <li class="border-border mt-1 border-t pt-1 sm:hidden">
                <NavigationMenuLink href="/pricing" current={pricing()}>
                  Pricing
                </NavigationMenuLink>
              </li>
              <li class="sm:hidden">
                <NavigationMenuLink href="https://docs.texfolia.com/">
                  Docs
                </NavigationMenuLink>
              </li>
            </ul>
          </NavigationMenuContent>
        </NavigationMenuItem>
        <NavigationMenuItem class="hidden sm:block">
          <NavigationMenuLink href="/pricing" current={pricing()}>
            Pricing
          </NavigationMenuLink>
        </NavigationMenuItem>
        <NavigationMenuItem class="hidden sm:block">
          <NavigationMenuLink href="https://docs.texfolia.com/">
            Docs
            <ArrowUpRight
              class="size-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </NavigationMenuLink>
        </NavigationMenuItem>
      </NavigationMenuList>
      <NavigationMenuViewport sideOffset={10} collisionPadding={12} />
    </NavigationMenu>
  );
}

export function SiteLayout(props: ParentProps) {
  const signedIn = createMemo(() => loadAccountId());
  const navigate = useNavigate();
  return (
    <div class={[marketing.site, "flex min-h-dvh flex-col"]}>
      <Button
        class="absolute -top-20 left-4 z-10 focus:top-3"
        render={(props) => (
          <a {...props} href="#main" target="_self">
            {props.children}
          </a>
        )}
      >
        Skip to content
      </Button>
      <header
        class={[
          marketing.width,
          "border-border flex h-16 items-center gap-2 border-b sm:h-18 sm:gap-8",
        ]}
      >
        <Wordmark />
        <SiteNavigation />
        <Button
          size="lg"
          class="sm:ms-auto"
          onClick={() => navigate(signedIn() ? "/projects" : "/login")}
        >
          {signedIn() ? "Projects" : "Sign in"}
        </Button>
      </header>
      {props.children}
      <footer
        class={[
          marketing.width,
          "border-border mt-auto flex flex-wrap items-center justify-between gap-x-8 gap-y-5 border-t py-9",
        ]}
      >
        <Wordmark />
        <nav
          aria-label="Footer"
          class={[
            marketing.links,
            "flex flex-wrap gap-x-6 gap-y-4 text-sm sm:gap-x-8",
          ]}
        >
          <a href="https://docs.texfolia.com/">Docs</a>
          <a href="/pricing">Pricing</a>
          <a href="/privacy">Privacy</a>
          <a href="/terms">Terms</a>
        </nav>
      </footer>
    </div>
  );
}
