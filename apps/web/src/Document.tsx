import { getRequestEvent, HydrationScript } from "@solidjs/web";
import type { ParentProps } from "solid-js";

import { usesWorkspaceTheme } from "~/lib/editor/themes/page-theme";
import { initialAppearance } from "~/lib/editor/themes/theme-cookie";

import fields from "~/components/ui/fields.module.css";
import surface from "~/components/ui/surface.module.css";

export default function Document(props: ParentProps) {
  const request = getRequestEvent()?.request;
  const scheme =
    request && usesWorkspaceTheme(new URL(request.url).pathname)
      ? initialAppearance(request.headers.get("cookie") ?? "").scheme
      : undefined;
  return (
    <html lang="en" data-color-scheme={scheme}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <style>@layer ui-sdk, theme, base, components, utilities;</style>
        <title>Texfolia</title>
        <HydrationScript />
      </head>
      <body
        class={[
          "web-page bg-background text-foreground",
          surface.surface,
          fields.fields,
        ]}
      >
        {props.children}
      </body>
    </html>
  );
}
