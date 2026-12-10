import { IconMenu2 } from "@tabler/icons-react";
import { ClientOnly, Link } from "@tanstack/react-router";
import { Button, buttonVariants } from "@texfolia/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@texfolia/ui/components/dropdown-menu";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  navigationMenuTriggerStyle,
} from "@texfolia/ui/components/navigation-menu";
import { Separator } from "@texfolia/ui/components/separator";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@texfolia/ui/components/sheet";
import { type ComponentType, lazy, Suspense, useState } from "react";

import { useAppSession } from "#/lib/auth/app-session";

import { docsUrl, productLinks } from "./marketing-links";

// Only signed-in visitors have notifications or shortcuts.
const NotificationsMenu: ComponentType = import.meta.env.SSR
  ? () => null
  : lazy<ComponentType>(() =>
      import("#/lib/notifications/notifications-menu").then(
        (module) => ({ default: module.NotificationsMenu }),
        () => ({ default: () => null }),
      ),
    );

const NavigationShortcuts: ComponentType<{ userId: string }> = import.meta.env
  .SSR
  ? () => null
  : lazy<ComponentType<{ userId: string }>>(() =>
      import("#/components/navigation-shortcuts").then(
        (module) => ({ default: module.NavigationShortcuts }),
        // The page works without them.
        () => ({ default: () => null }),
      ),
    );

function DesktopNavigation() {
  return (
    <NavigationMenu aria-label="Main navigation" className="hidden md:flex">
      <NavigationMenuList>
        <NavigationMenuItem>
          <NavigationMenuTrigger>Products</NavigationMenuTrigger>
          <NavigationMenuContent className="w-56">
            <ul>
              {productLinks.map(({ to, label }) => (
                <li key={to}>
                  <NavigationMenuLink
                    render={<Link to={to} />}
                    className="min-h-10 aria-[current=page]:font-semibold"
                    closeOnClick
                  >
                    {label}
                  </NavigationMenuLink>
                </li>
              ))}
            </ul>
          </NavigationMenuContent>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink
            render={<Link to="/pricing" />}
            className={navigationMenuTriggerStyle()}
          >
            Pricing
          </NavigationMenuLink>
        </NavigationMenuItem>
        <NavigationMenuItem>
          <NavigationMenuLink
            href={docsUrl}
            className={navigationMenuTriggerStyle()}
          >
            Docs
          </NavigationMenuLink>
        </NavigationMenuItem>
      </NavigationMenuList>
    </NavigationMenu>
  );
}

function MobileNavigation() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const linkClass = buttonVariants({
    variant: "ghost",
    className:
      "min-h-11 w-full justify-start aria-[current=page]:font-semibold",
  });
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger
        aria-label="Menu"
        render={
          <Button
            variant="ghost"
            size="icon-lg"
            className="size-11 md:hidden"
          />
        }
      >
        <IconMenu2 aria-hidden="true" />
      </SheetTrigger>
      <SheetContent className="max-w-sm overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Menu</SheetTitle>
        </SheetHeader>
        <nav
          aria-label="Main navigation"
          className="flex flex-col gap-4 px-4 pb-6"
        >
          <div>
            <h2 className="text-muted-foreground px-3 pb-1 text-sm font-medium">
              Products
            </h2>
            <ul>
              {productLinks.map(({ to, label }) => (
                <li key={to}>
                  <Link to={to} className={linkClass} onClick={close}>
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <Separator />
          <div>
            <Link to="/pricing" className={linkClass} onClick={close}>
              Pricing
            </Link>
            <a href={docsUrl} className={linkClass} onClick={close}>
              Docs
            </a>
          </div>
        </nav>
      </SheetContent>
    </Sheet>
  );
}

export function Header({ authPage = false }: { authPage?: boolean }) {
  const user = useAppSession();
  return (
    <header className="[&_:is(a,button):focus-visible]:outline-foreground bg-background sticky top-0 isolate z-40 h-[var(--site-header-height,4.5rem)] shrink-0 border-b [&_:is(a,button):focus-visible]:outline-2 [&_:is(a,button):focus-visible]:outline-offset-2">
      <ClientOnly>
        {user && (
          <Suspense>
            <NavigationShortcuts key={user.id} userId={user.id} />
          </Suspense>
        )}
      </ClientOnly>
      <a
        href={authPage ? "#auth-form" : "#main-content"}
        className="bg-background sr-only top-2 left-2 z-50 rounded-lg p-3 focus:not-sr-only focus:absolute focus-visible:outline-2 focus-visible:outline-current"
      >
        {authPage ? "Skip to form" : "Skip to content"}
      </a>
      <div className="mx-auto flex h-full max-w-7xl items-center gap-1 px-4 sm:gap-3 sm:px-8">
        <Link
          to="/"
          className="font-heading mr-auto rounded-sm text-xl font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current sm:text-2xl"
        >
          Texfolia
          <span aria-hidden="true" className="text-muted-foreground">
            .
          </span>
        </Link>
        <DesktopNavigation />
        <MobileNavigation />
        {user && (
          <ClientOnly>
            <Suspense>
              <NotificationsMenu />
            </Suspense>
          </ClientOnly>
        )}
        {user && (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" className="min-w-0 shrink" />}
            >
              <span className="max-w-15 truncate sm:max-w-36">{user.name}</span>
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
        {(user || !authPage) && (
          <Link
            to={user ? "/projects" : "/login"}
            className={buttonVariants({ size: "lg" })}
          >
            {user ? "Projects" : "Start for free"}
          </Link>
        )}
      </div>
    </header>
  );
}
