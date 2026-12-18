import { Menu, X } from "@lucide/solid";
import { useLocation, useNavigate } from "@solidjs/router";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { createMemo, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { loadAccountId } from "~/data/auth/flows";

import { DesktopNavigation, MobileNavigation } from "./site-navigation";
import { Container, Wordmark } from "./site-section";

import navigation from "./site-navigation.module.css";
import buttonStyles from "~/components/ui/button.module.css";

export function SiteHeader() {
  const location = useLocation();
  const navigate = useNavigate();
  const signedIn = createMemo(() => loadAccountId());
  const isPricing = () => location.pathname === "/pricing";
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
      <header class="bg-background/90 sticky top-0 z-40 backdrop-blur-md">
        <Container class="flex h-16 items-center justify-between gap-4">
          <Wordmark />

          <div class="flex items-center gap-1.5 sm:gap-2.5">
            <DesktopNavigation isPricing={isPricing()} />

            <Button
              variant="secondary"
              class="h-10 px-4 text-sm"
              onClick={() => navigate(signedIn() ? "/projects" : "/login")}
            >
              {signedIn() ? "Projects" : "Sign in"}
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
                <div class="flex h-16 shrink-0 items-center justify-between px-4">
                  <Wordmark />
                  <DialogClose
                    aria-label="Close navigation"
                    class={navigation.mobileMenuClose}
                  >
                    <X class="size-5" strokeWidth={1.75} aria-hidden="true" />
                  </DialogClose>
                </div>

                <MobileNavigation isPricing={isPricing()} />

                <div class="grid shrink-0 gap-2.5 border-t bg-(--ui-background) px-5 py-5">
                  <DialogClose
                    data-variant="default"
                    data-size="lg"
                    class={[buttonStyles.button, "h-11 w-full"]}
                    onClick={() => navigate("/projects")}
                  >
                    {signedIn() ? "Projects" : "Open Texfolia"}
                  </DialogClose>
                  <Show when={!signedIn()}>
                    <DialogClose
                      data-variant="secondary"
                      data-size="lg"
                      class={[buttonStyles.button, "h-11 w-full"]}
                      onClick={() => navigate("/login")}
                    >
                      Sign in
                    </DialogClose>
                  </Show>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </Container>
      </header>
    </>
  );
}
