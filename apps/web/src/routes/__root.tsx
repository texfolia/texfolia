import inter from "@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url";
import { type QueryClient, useQuery } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  HeadContent,
  ScriptOnce,
  Scripts,
  useLocation,
} from "@tanstack/react-router";
import type { ReactNode } from "react";

import { ErrorPage, NotFoundPage } from "#components/error-page.tsx";
import favicon from "#lib/assets/favicon.svg";
import { defaultAppearance } from "#lib/editor/themes/default-theme.ts";
import {
  pageThemeStyle,
  usesWorkspaceTheme,
} from "#lib/editor/themes/page-theme.ts";
import {
  chosenThemesQuery,
  ThemeProvider,
  useTheme,
} from "#lib/editor/themes/theme-context.tsx";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";

import styles from "../styles.css?url";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    beforeLoad: async ({ context }) => {
      const { user, settings } =
        await context.queryClient.ensureQueryData(viewerQuery);
      await context.queryClient.ensureQueryData(
        chosenThemesQuery(settings.appearance),
      );
      return { user };
    },
    head: () => ({
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
        { name: "text-scale", content: "scale" },
        { title: "Texfolia" },
      ],
      links: [
        { rel: "icon", href: favicon },
        { rel: "preload", href: inter, as: "font", crossOrigin: "" },
        { rel: "stylesheet", href: styles },
      ],
    }),
    shellComponent: Shell,
    errorComponent: ErrorPage,
    notFoundComponent: NotFoundPage,
  },
);

function Shell({ children }: { children: ReactNode }) {
  // The error page has to show even when this could not load.
  const viewer = useQuery(viewerQuery).data;
  return (
    <ThemeProvider
      appearance={viewer?.settings.appearance ?? defaultAppearance}
    >
      <Document>{children}</Document>
    </ThemeProvider>
  );
}

const markSystemDark = `matchMedia("(prefers-color-scheme: dark)").matches&&document.documentElement.classList.add("dark")`;

function Document({ children }: { children: ReactNode }) {
  const { appearance, theme, light, dark } = useTheme();
  const pathname = useLocation({ select: (location) => location.pathname });
  const themed = usesWorkspaceTheme(pathname);
  return (
    <html
      lang="en"
      className={theme.mode === "dark" ? "dark" : ""}
      data-color-scheme={themed ? appearance.scheme : undefined}
      data-theme={themed ? theme.id : undefined}
      data-editor={pathname.startsWith("/project/") ? "" : undefined}
      suppressHydrationWarning
    >
      <head>
        <style>{"@layer ui-sdk, theme, base, components, utilities;"}</style>
        <HeadContent />
        {themed && (
          <style
            dangerouslySetInnerHTML={{ __html: pageThemeStyle(light, dark) }}
          />
        )}
      </head>
      <body>
        {appearance.scheme === "system" && (
          <ScriptOnce>{markSystemDark}</ScriptOnce>
        )}
        <div className="bg-background text-foreground min-h-dvh">
          {children}
        </div>
        <Scripts />
      </body>
    </html>
  );
}
