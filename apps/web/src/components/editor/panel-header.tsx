import { Toolbar } from "@base-ui/react/toolbar";
import { cn } from "cn";
import type { ComponentProps, ReactNode } from "react";

import { Button } from "#/components/ui/button";

/** A compact title bar for an editor or preview panel. */
export function PanelHeader({
  title,
  children,
  className,
}: {
  title: string;
  /** Actions at the end, such as a `PanelActions` toolbar. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header
      data-slot="panel-header"
      className={cn("bg-background shrink-0 border-b", className)}
    >
      <div className="flex h-7 items-center gap-2 px-2">
        <span
          className="min-w-0 flex-1 truncate text-xs font-medium"
          title={title}
        >
          {title}
        </span>
        {children}
      </div>
    </header>
  );
}

/** A toolbar of icon buttons: one tab stop, arrow keys between buttons. */
export function PanelActions({
  children,
  label,
}: {
  children: ReactNode;
  label: string;
}) {
  return (
    <Toolbar.Root
      data-slot="panel-actions"
      aria-label={label}
      className="flex shrink-0 items-center gap-0.5"
    >
      {children}
    </Toolbar.Root>
  );
}

/** An icon button in `PanelActions`. `label` names it and shows on hover. */
export function PanelAction({
  label,
  children,
  ...props
}: Omit<ComponentProps<typeof Toolbar.Button>, "render"> & { label: string }) {
  return (
    <Toolbar.Button
      {...props}
      aria-label={label}
      title={label}
      render={<Button variant="ghost" size="icon-xs" />}
    >
      {children}
    </Toolbar.Button>
  );
}
