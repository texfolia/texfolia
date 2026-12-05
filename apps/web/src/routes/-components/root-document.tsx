import { TanStackDevtools } from "@tanstack/react-devtools";
import {
  HeadContent,
  Link,
  Outlet,
  Scripts,
  useRouterState,
} from "@tanstack/react-router";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { Button, buttonVariants } from "@texfolia/ui/components/button";
import { Toaster } from "@texfolia/ui/components/toast";
import { TooltipProvider } from "@texfolia/ui/components/tooltip";
import { useLayoutEffect } from "react";

import { Footer } from "#/components/footer";
import { Header } from "#/components/header";
import { clearAppTheme, isAppPath } from "#/lib/theme/theme-bootstrap";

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
        <TooltipProvider>
          <Outlet />
          <Toaster />
        </TooltipProvider>
        {import.meta.env.DEV && (
          <TanStackDevtools
            config={{
              position: "bottom-right",
            }}
            plugins={[
              {
                name: "Tanstack Router",
                render: <TanStackRouterDevtoolsPanel />,
              },
            ]}
          />
        )}
        <Scripts />
      </body>
    </html>
  );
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

export function RouteNotice({
  title,
  description,
  retry,
}: {
  title: string;
  description: string;
  retry?: () => void;
}) {
  return (
    <div className="flex min-h-svh flex-col">
      <Header />
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-6 py-20"
      >
        <h1 className="font-heading text-3xl font-semibold tracking-tight sm:text-4xl">
          {title}
        </h1>
        <p className="text-muted-foreground mt-6 max-w-lg leading-7">
          {description}
        </p>
        <div className="mt-8 flex gap-3">
          {retry && <Button onClick={retry}>Try again</Button>}
          <Link
            to="/projects"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to projects
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
