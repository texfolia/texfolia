import notoSansLatin from "@fontsource-variable/noto-sans/files/noto-sans-latin-wght-normal.woff2?url";
import { createRootRoute } from "@tanstack/react-router";

import { getSession } from "#/lib/auth.functions";
import {
  isAppPath,
  siteThemeBootstrap,
  themeBootstrap,
} from "#/lib/theme/theme-bootstrap";
import { RootDocument, RouteNotice } from "#/routes/-components/root-document";

import appCss from "../styles.css?url";

export const Route = createRootRoute({
  beforeLoad: async ({ location }) => {
    const site = !isAppPath(location.pathname);
    return {
      site,
      appUser: site ? null : ((await getSession())?.user ?? null),
    };
  },
  head: ({ match }) => ({
    scripts: match.context.site
      ? [{ children: siteThemeBootstrap }]
      : match.context.appUser
        ? [{ children: themeBootstrap(match.context.appUser.id) }]
        : [],
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1",
      },
      {
        title: "Texfolia",
      },
    ],
    links: [
      {
        rel: "preload",
        href: notoSansLatin,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "icon",
        type: "image/svg+xml",
        href: "/favicon.svg",
      },
    ],
  }),
  errorComponent: () => (
    <RouteNotice
      title="We couldn’t open this page"
      description="Check your connection and try again. If you followed a shared link, make sure you’re signed in with an account that has access."
      retry={() => window.location.reload()}
    />
  ),
  notFoundComponent: () => (
    <RouteNotice
      title="This page isn’t here"
      description="The link may have changed, or this content is no longer available."
    />
  ),
  shellComponent: RootDocument,
});
