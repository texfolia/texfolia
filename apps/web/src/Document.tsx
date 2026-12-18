import { HydrationScript } from "@solidjs/web";
import type { ParentProps } from "solid-js";

import fields from "~/components/ui/fields.module.css";
import surface from "~/components/ui/surface.module.css";

export default function Document(props: ParentProps) {
  return (
    <html lang="en">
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
