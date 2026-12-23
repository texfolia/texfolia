import { type QueryClient, useQuery } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  HeadContent,
  ScriptOnce,
  Scripts,
  useLocation,
} from "@tanstack/react-router";
import type { ReactNode } from "react";

import favicon from "#lib/assets/favicon.svg";
import { ErrorPage, NotFoundPage } from "#lib/components/error-page.tsx";
import {
  pageThemeStyle,
  usesWorkspaceTheme,
} from "#lib/editor/themes/page-theme.ts";
import { ThemeProvider, useTheme } from "#lib/editor/themes/theme-context.tsx";
import { defaultSettings } from "#lib/settings/settings.schema.ts";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";

import styles from "../styles.css?url";

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    beforeLoad: async ({ context }) => {
      const { user } = await context.queryClient.ensureQueryData(viewerQuery);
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
  const { settings } = useQuery(viewerQuery).data ?? {
    settings: defaultSettings,
  };
  return (
    <ThemeProvider appearance={settings.appearance}>
      <Document>{children}</Document>
    </ThemeProvider>
  );
}

const markSystemDark = `matchMedia("(prefers-color-scheme: dark)").matches&&document.documentElement.classList.add("dark")`;

function Document({ children }: { children: ReactNode }) {
  const { appearance, theme, light, dark } = useTheme();
  const themed = usesWorkspaceTheme(
    useLocation({ select: ({ pathname }) => pathname }),
  );
  return (
    <html
      lang="en"
      className={theme.mode === "dark" ? "dark" : ""}
      data-color-scheme={themed ? appearance.scheme : undefined}
      data-theme={themed ? theme.id : undefined}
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
