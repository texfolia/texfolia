import {
  Tabs as TabsPrimitive,
  TabsIndicator,
  TabsList as TabsListPrimitive,
  TabsPanel,
  TabsTab,
} from "@ui-sdk/react/tabs";
import { cn } from "cn";
import * as React from "react";

type TabsSize = "sm" | "default" | "lg";

const TabsSizeContext = React.createContext<TabsSize>("default");

const sizeClass: Record<TabsSize, string> = {
  default: "h-8.5 px-[calc(--spacing(2.5)-1px)] sm:h-7.5",
  lg: "h-9.5 px-[calc(--spacing(3)-1px)] sm:h-8.5",
  sm: "h-7.5 px-[calc(--spacing(2)-1px)] sm:h-6.5",
};

function Tabs({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive>) {
  return (
    <TabsPrimitive
      className={cn("flex flex-col gap-2 data-vertical:flex-row", className)}
      {...props}
    />
  );
}

function TabsList({
  className,
  variant = "default",
  size = "default",
  children,
  ...props
}: Omit<React.ComponentProps<typeof TabsListPrimitive>, "children"> & {
  children?: React.ReactNode;
  variant?: "default" | "underline";
  size?: TabsSize;
}) {
  return (
    <TabsListPrimitive
      className={cn(
        "text-muted-foreground relative z-0 flex w-fit items-center justify-center gap-x-0.5 data-vertical:flex-col",
        variant === "default"
          ? "bg-muted text-muted-foreground/72 rounded-lg p-0.5"
          : "*:data-[slot=tabs-tab]:hover:bg-accent data-horizontal:py-1 data-vertical:px-1",
        className,
      )}
      {...props}
    >
      <TabsSizeContext value={size}>{children}</TabsSizeContext>
      <TabsIndicator
        className={cn(
          "absolute bottom-0 left-0 h-(--active-tab-height) w-(--active-tab-width) translate-x-(--active-tab-left) -translate-y-(--active-tab-bottom) transition-[width,translate] duration-200 ease-out not-data-visible:hidden data-[activation-direction=none]:transition-none",
          variant === "underline"
            ? "bg-primary z-10 data-horizontal:h-0.5 data-horizontal:translate-y-px data-vertical:w-0.5 data-vertical:-translate-x-px"
            : "bg-background dark:bg-input -z-1 rounded-md shadow-sm/5",
        )}
      />
    </TabsListPrimitive>
  );
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsTab>) {
  const size = React.use(TabsSizeContext);
  return (
    <TabsTab
      className={cn(
        "hover:text-muted-foreground focus-visible:ring-ring data-selected:text-foreground relative flex shrink-0 grow cursor-pointer items-center justify-center gap-1.5 rounded-md border border-transparent text-base font-medium whitespace-nowrap transition-[color,background-color,box-shadow] outline-none focus-visible:ring-2 data-disabled:pointer-events-none data-disabled:opacity-64 data-vertical:w-full data-vertical:justify-start sm:text-sm [&_svg]:pointer-events-none [&_svg]:-mx-0.5 [&_svg]:shrink-0 [&_svg:not([class*='opacity-'])]:opacity-80 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4",
        sizeClass[size],
        className,
      )}
      {...props}
    />
  );
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPanel>) {
  return (
    <TabsPanel className={cn("flex-1 outline-none", className)} {...props} />
  );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
