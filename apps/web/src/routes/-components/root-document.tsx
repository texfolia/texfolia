import {
  HeadContent,
  Outlet,
  Scripts,
  useRouteContext,
  useRouterState,
} from "@tanstack/react-router";
import { Toaster } from "@texfolia/ui/components/toast";
import { TooltipProvider } from "@texfolia/ui/components/tooltip";
import { lazy, Suspense, useLayoutEffect } from "react";

import { seedAppSession } from "#/features/auth/app-session";
import { clearAppTheme, isAppPath } from "#/lib/theme/theme-bootstrap";

import type { RouteNoticeProps } from "./route-notice";

// Only development loads the devtools, and then after the page.
const Devtools = import.meta.env.DEV
  ? lazy(async () => ({ default: (await import("./devtools")).Devtools }))
  : null;

// Every page's first bundle includes the root route's components. The site
// header and footer are their own chunk, needed only by these notices.
const LazyRouteNotice = lazy(async () => ({
  default: (await import("./route-notice")).RouteNotice,
}));

export function RootDocument() {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className="caret-foreground [:where(&)_*]:border-border [:where(&)_*]:outline-ring/50 [scrollbar-color:var(--border)_var(--background)] font-sans scheme-light selection:bg-(--selection) selection:text-(--selection-foreground) [&_[data-slot=input]]:text-(--input-foreground) [&_[data-slot=input]]:placeholder:text-(--input-placeholder) [&_[data-slot=textarea]]:text-(--input-foreground) [&_[data-slot=textarea]]:placeholder:text-(--input-placeholder) [&_select]:text-(--input-foreground) [&.dark]:scheme-dark"
    >
      <head>
        <HeadContent />
      </head>
      <body className="bg-background text-foreground antialiased has-[[data-workspace-status]]:[&_[data-slot=toast-viewport]]:bottom-11">
        <BrandThemeReset />
        <SessionSeed />
        <TooltipProvider>
          <Outlet />
          <Toaster />
        </TooltipProvider>
        {Devtools && (
          <Suspense>
            <Devtools />
          </Suspense>
        )}
        <Scripts />
      </body>
    </html>
  );
}

// Hydration reuses the root context the server rendered, so the browser's
// session copy starts from it instead of asking again on the next navigation.
function SessionSeed() {
  const { site, appUser } = useRouteContext({ from: "__root__" });
  if (!site) seedAppSession(appUser);
  return null;
}

function BrandThemeReset() {
  const site = useRouterState({
    select: (state) => !isAppPath(state.location.pathname),
  });
  useLayoutEffect(() => {
    if (!site) return;
    const root = document.documentElement;
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    const update = () => root.classList.toggle("dark", scheme.matches);
    clearAppTheme(root);
    update();
    scheme.addEventListener("change", update);
    return () => scheme.removeEventListener("change", update);
  }, [site]);
  return null;
}

export function RouteNotice(props: RouteNoticeProps) {
  return (
    <Suspense fallback={<div className="min-h-svh" />}>
      <LazyRouteNotice {...props} />
    </Suspense>
  );
}
