import { ClientOnly, Link } from "@tanstack/react-router";
import { Button, buttonVariants } from "@texfolia/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@texfolia/ui/components/dropdown-menu";
import { cn } from "cn";
import {
  type ComponentType,
  lazy,
  Suspense,
  useSyncExternalStore,
} from "react";

import { NotificationsMenu } from "#/components/notifications-menu";
import { authClient } from "#/lib/auth-client";

// Only signed-in visitors have shortcuts, and they bring the settings store.
const NavigationShortcuts = lazy<ComponentType<{ userId: string }>>(() =>
  import("#/components/navigation-shortcuts").then(
    (module) => ({ default: module.NavigationShortcuts }),
    // The page works without them.
    () => ({ default: () => null }),
  ),
);

function subscribeToScroll(onChange: () => void) {
  window.addEventListener("scroll", onChange, { passive: true });
  return () => window.removeEventListener("scroll", onChange);
}

/** Clear over the hero until the page scrolls, solid elsewhere. */
function HeaderSurface({ overHero }: { overHero: boolean }) {
  const scrolled = useSyncExternalStore(
    subscribeToScroll,
    () => window.scrollY > 24,
    () => false,
  );
  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-0 -z-10 border-b",
        overHero
          ? "bg-background/80 backdrop-blur-md transition-opacity duration-200 ease-out motion-reduce:transition-none"
          : "bg-background",
        overHero && !scrolled && "opacity-0",
      )}
    />
  );
}

function SiteNavigation({ signedIn }: { signedIn: boolean }) {
  return (
    <nav
      aria-label="Main navigation"
      className={cn(
        "flex h-8 items-center gap-5 text-sm sm:gap-7 [&_a]:rounded-sm [&_a]:underline-offset-4 [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-4 [&_a:focus-visible]:outline-current [&_a:hover]:underline",
        signedIn && "max-sm:order-last max-sm:w-full",
      )}
    >
      <Link to="/templates">Templates</Link>
      <Link to="/pricing">Pricing</Link>
      {signedIn && <Link to="/settings/billing">Billing</Link>}
    </nav>
  );
}

export function Header({
  overHero = false,
  authPage = false,
}: {
  overHero?: boolean;
  authPage?: boolean;
}) {
  const { data: session } = authClient.useSession();
  return (
    <header className="[&_:is(a,button):focus-visible]:outline-foreground sticky top-0 isolate z-40 h-[var(--site-header-height,5.5rem)] shrink-0 sm:h-[var(--site-header-height,4.5rem)] [&_:is(a,button):focus-visible]:outline-2 [&_:is(a,button):focus-visible]:outline-offset-2">
      <HeaderSurface overHero={overHero} />
      <ClientOnly>
        {session && (
          <Suspense>
            <NavigationShortcuts
              key={session.user.id}
              userId={session.user.id}
            />
          </Suspense>
        )}
      </ClientOnly>
      <a
        href={authPage ? "#auth-form" : "#main-content"}
        className="bg-background sr-only top-2 left-2 z-50 rounded-lg p-3 focus:not-sr-only focus:absolute focus-visible:outline-2 focus-visible:outline-current"
      >
        {authPage ? "Skip to form" : "Skip to content"}
      </a>
      <div
        className={cn(
          "mx-auto flex h-full max-w-7xl flex-wrap content-center items-center gap-x-3 px-5 sm:flex-nowrap sm:gap-x-5 sm:px-8",
          session && "max-sm:gap-x-1.5",
        )}
      >
        <Link
          to="/"
          className="font-heading mr-auto rounded-sm text-xl font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current sm:text-2xl"
        >
          Texfolia
          <span aria-hidden="true" className="text-muted-foreground">
            .
          </span>
        </Link>
        <SiteNavigation signedIn={Boolean(session)} />
        {session && <NotificationsMenu />}
        {session && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" className="min-w-0 shrink" />}
            >
              <span className="max-w-15 truncate sm:max-w-36">
                {session.user.name}
              </span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuGroup>
                <DropdownMenuItem render={<Link to="/settings/account" />}>
                  Account
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link to="/settings/preferences" />}>
                  Settings
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link to="/settings/billing" />}>
                  Billing
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {(session || !authPage) && (
          <Link
            to={session ? "/projects" : "/login"}
            className={buttonVariants({ size: "lg" })}
          >
            {session ? "Projects" : "Sign in"}
          </Link>
        )}
      </div>
    </header>
  );
}
