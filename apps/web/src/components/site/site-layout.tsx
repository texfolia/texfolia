import { ArrowUpRight, Menu, X } from "@lucide/solid";
import type { ParentProps } from "solid-js";

import { LogoMark } from "#/components/logo";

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

function ProductLinks(props: { onNavigate?: () => void }) {
  return (
    <>
      <a href="/#editor" target="_self" onClick={props.onNavigate}>
        Editor
      </a>
      <a href="/#language-tools" target="_self" onClick={props.onNavigate}>
        Language tools
      </a>
      <a href="/#compile-api" target="_self" onClick={props.onNavigate}>
        Compile API
      </a>
      <a href="/pricing" onClick={props.onNavigate}>
        Pricing
      </a>
      <a
        href="https://docs.texfolia.com/"
        onClick={props.onNavigate}
        class="inline-flex items-center gap-1"
      >
        Docs{" "}
        <ArrowUpRight class="size-3.5" strokeWidth={1.75} aria-hidden="true" />
      </a>
    </>
  );
}

export function SiteLayout(props: ParentProps) {
  let menu: HTMLDivElement | undefined;
  return (
    <div class="site dark flex min-h-dvh flex-col">
      <a
        href="#main"
        target="_self"
        class="site-button absolute -top-20 left-4 z-10 focus:top-3"
      >
        Skip to content
      </a>
      <header class="site-width border-border flex h-16 items-center justify-between border-b md:h-[4.5rem]">
        <Wordmark />
        <nav
          aria-label="Main"
          class="site-links flex items-center gap-4 text-sm md:gap-7 lg:gap-9 lg:text-[0.9375rem]"
        >
          <div class="hidden items-center gap-6 md:flex lg:gap-9">
            <ProductLinks />
          </div>
          <a href="/login" class="border-border md:border-l md:pl-7 lg:pl-9">
            Sign in
          </a>
          <button
            type="button"
            popovertarget="site-menu"
            aria-label="Navigation menu"
            class="group hover:bg-muted -mr-2 grid size-10 place-items-center rounded-md md:hidden"
          >
            <Menu
              class="size-5 group-has-[+_:popover-open]:hidden"
              aria-hidden="true"
            />
            <X
              class="hidden size-5 group-has-[+_:popover-open]:block"
              aria-hidden="true"
            />
          </button>
          <div
            id="site-menu"
            popover="auto"
            ref={(element) => {
              menu = element;
            }}
            class="border-border bg-background inset-x-0 top-16 m-0 max-h-[calc(100dvh-4rem)] w-full overflow-auto overscroll-contain border-b text-base text-inherit md:hidden"
          >
            <div class="site-width grid py-3 [&>a]:py-3">
              <ProductLinks onNavigate={() => menu?.hidePopover()} />
            </div>
          </div>
        </nav>
      </header>
      {props.children}
      <footer class="site-width border-border mt-auto flex flex-wrap items-center justify-between gap-x-8 gap-y-5 border-t py-9">
        <Wordmark />
        <nav
          aria-label="Footer"
          class="site-links flex flex-wrap gap-x-6 gap-y-4 text-sm sm:gap-x-8"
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
