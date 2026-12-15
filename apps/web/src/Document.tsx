import { HydrationScript } from "@solidjs/web";
import type { ParentProps } from "solid-js";

import surface from "~/styles/surface.module.css";

export default function Document(props: ParentProps) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Texfolia</title>
        <HydrationScript />
      </head>
      <body class={["web-page bg-background text-foreground", surface.surface]}>
        {props.children}
      </body>
    </html>
  );
}
