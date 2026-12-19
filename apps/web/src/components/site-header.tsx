import { Menu, X } from "@lucide/solid";
import { useLocation, useNavigate } from "@solidjs/router";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { createMemo, createSignal, onSettled } from "solid-js";

import { Button } from "~/components/ui/button";
import { loadAccountId } from "~/data/flows";

import { Container, Wordmark } from "./site-section";
import { DesktopNavigation, MobileNavigation } from "./ui/site-navigation";

import marketing from "./site.module.css";
import navigation from "./ui/site-navigation.module.css";
import buttonStyles from "~/components/ui/button.module.css";

export function SiteHeader() {
  const location = useLocation();
  const navigate = useNavigate();
  const signedIn = createMemo(() => loadAccountId());
  const isPricing = () => location.pathname === "/pricing";
  const [scrolled, setScrolled] = createSignal(false);
  onSettled(() => {
    const update = () => setScrolled(window.scrollY > 0);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  });
  return (
    <>
      <Button
        size="sm"
        class="absolute -top-20 left-4 z-50 focus:top-3"
        render={(buttonProps) => (
          <a {...buttonProps} href="#main" target="_self">
            {buttonProps.children}
          </a>
        )}
      >
        Skip to content
      </Button>
      <header
        id="site-header"
        data-scrolled={scrolled() ? "" : undefined}
        class={[marketing.header, "sticky top-0 z-40"]}
      >
        <Container class="grid h-14 grid-cols-[1fr_auto] items-center gap-4 sm:grid-cols-[1fr_auto_1fr]">
          <div class="justify-self-start">
            <Wordmark />
          </div>

          <div class="hidden justify-self-center sm:flex">
            <DesktopNavigation isPricing={isPricing()} />
          </div>

          <div class="flex items-center gap-2 justify-self-end">
            <Button
              variant="default"
              onClick={() => navigate(signedIn() ? "/projects" : "/login")}
            >
              {signedIn() ? "Projects" : "Log in"}
            </Button>

            <Dialog>
              <DialogTrigger
                aria-label="Navigation menu"
                class={[navigation.mobileNavTrigger, "sm:hidden"]}
              >
                <Menu class="size-5" strokeWidth={1.75} aria-hidden="true" />
              </DialogTrigger>
              <DialogContent class={navigation.mobileMenuDialog}>
                <DialogTitle class="sr-only">Navigation menu</DialogTitle>
                <div class="flex h-14 shrink-0 items-center justify-between border-b border-white/[0.06] px-4">
                  <Wordmark />
                  <DialogClose
                    aria-label="Close navigation"
                    class={navigation.mobileMenuClose}
                  >
                    <X class="size-5" strokeWidth={1.75} aria-hidden="true" />
                  </DialogClose>
                </div>

                <MobileNavigation isPricing={isPricing()} />

                <div class="grid shrink-0 gap-2.5 border-t border-white/[0.08] bg-(--ui-background) px-5 py-5">
                  <DialogClose
                    data-variant="default"
                    data-size="lg"
                    class={[buttonStyles.button, "w-full"]}
                    onClick={() =>
                      navigate(signedIn() ? "/projects" : "/login")
                    }
                  >
                    {signedIn() ? "Projects" : "Log in"}
                  </DialogClose>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </Container>
      </header>
    </>
  );
}
