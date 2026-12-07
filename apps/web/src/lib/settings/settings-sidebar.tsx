import { cn } from "cn";
import type { ComponentProps } from "react";

export const settingsNavItem =
  "flex min-h-9 min-w-0 items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring aria-[current]:bg-sidebar-accent aria-[current]:font-medium aria-[current]:text-sidebar-accent-foreground [&_svg]:size-4 [&_svg]:shrink-0";

export function SettingsSidebar({
  className,
  ...props
}: ComponentProps<"aside">) {
  return (
    <aside
      className={cn(
        "bg-sidebar text-sidebar-foreground border-sidebar-border min-w-0 shrink-0 border-b md:border-r md:border-b-0",
        className,
      )}
      {...props}
    />
  );
}
