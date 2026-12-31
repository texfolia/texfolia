import { ArrowRight01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import {
  Menu as DropdownMenu,
  MenuCheckboxItem,
  MenuContent,
  MenuGroup as DropdownMenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup as DropdownMenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSub as DropdownMenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger as DropdownMenuTrigger,
} from "@ui-sdk/react/menu";
import { cn } from "cn";
import * as React from "react";

import { Icon } from "#components/ui/icon.tsx";

// Context menus and the menu bar are made of the same parts.
const contentClass =
  "not-[class*='w-']:min-w-32 max-h-(--available-height) origin-(--transform-origin) overflow-y-auto overscroll-none rounded-lg border bg-popover not-dark:bg-clip-padding p-1 text-popover-foreground shadow-lg/5 outline-none";

const itemClass =
  "flex min-h-8 cursor-default select-none items-center gap-2 rounded-sm px-2 py-1 text-base text-foreground outline-none data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-64 data-inset:ps-8 sm:min-h-7 sm:text-sm [&>svg:not([class*='opacity-'])]:opacity-80 [&>svg:not([class*='size-'])]:size-4.5 sm:[&>svg:not([class*='size-'])]:size-4 [&>svg]:pointer-events-none [&>svg]:shrink-0";

const checkableItemClass =
  "grid min-h-8 cursor-default select-none grid-cols-[.75rem_1fr] items-center gap-2 rounded-sm py-1 ps-2 pe-4 text-base text-foreground outline-none has-[kbd]:pe-2 data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-64 sm:min-h-7 sm:text-sm [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0";

function DropdownMenuContent({
  className,
  align = "start",
  side = "bottom",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof MenuContent>) {
  return (
    <MenuContent
      align={align}
      side={side}
      sideOffset={sideOffset}
      className={cn(contentClass, className)}
      {...props}
    />
  );
}

function DropdownMenuItem({
  className,
  inset,
  variant = "default",
  ...props
}: React.ComponentProps<typeof MenuItem> & {
  inset?: boolean;
  variant?: "default" | "destructive";
}) {
  return (
    <MenuItem
      data-inset={inset ? "" : undefined}
      data-variant={variant}
      className={cn(
        itemClass,
        "data-[variant=destructive]:text-destructive [&>svg]:-mx-0.5",
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuCheckboxItem({
  className,
  children,
  value,
  ...props
}: Omit<React.ComponentProps<typeof MenuCheckboxItem>, "children" | "value"> & {
  children?: React.ReactNode;
  value?: string;
}) {
  const id = React.useId();
  return (
    <MenuCheckboxItem
      value={value ?? id}
      className={cn(checkableItemClass, className)}
      {...props}
    >
      <CheckableItemParts>{children}</CheckableItemParts>
    </MenuCheckboxItem>
  );
}

function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof MenuRadioItem>, "children"> & {
  children?: React.ReactNode;
}) {
  return (
    <MenuRadioItem className={cn(checkableItemClass, className)} {...props}>
      <CheckableItemParts>{children}</CheckableItemParts>
    </MenuRadioItem>
  );
}

function CheckableItemParts({ children }: { children: React.ReactNode }) {
  return (
    <>
      <MenuItemIndicator className="col-start-1 -ms-0.5">
        <Icon icon={Tick02Icon} />
      </MenuItemIndicator>
      <span className="col-start-2 flex min-w-0 items-center gap-2">
        {children}
      </span>
    </>
  );
}

function DropdownMenuLabel({
  className,
  inset,
  ...props
}: React.ComponentProps<typeof MenuGroupLabel> & { inset?: boolean }) {
  return (
    <MenuGroupLabel
      data-inset={inset ? "" : undefined}
      className={cn(
        "text-muted-foreground px-2 py-1.5 text-xs font-medium data-inset:ps-9 sm:data-inset:ps-8",
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof MenuSeparator>) {
  return (
    <MenuSeparator
      className={cn("bg-border mx-2 my-1 h-px", className)}
      {...props}
    />
  );
}

function DropdownMenuShortcut({
  className,
  ...props
}: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="dropdown-menu-shortcut"
      className={cn(
        "text-muted-foreground/72 ms-auto ps-4 font-sans text-xs font-medium tracking-widest",
        className,
      )}
      {...props}
    />
  );
}

function DropdownMenuSubTrigger({
  className,
  inset,
  children,
  ...props
}: Omit<React.ComponentProps<typeof MenuSubTrigger>, "children"> & {
  children?: React.ReactNode;
  inset?: boolean;
}) {
  return (
    <MenuSubTrigger
      data-inset={inset ? "" : undefined}
      className={cn(
        itemClass,
        "data-open:bg-accent data-open:text-accent-foreground [&>svg:not(:last-child)]:-mx-0.5",
        className,
      )}
      {...props}
    >
      {children}
      <Icon
        icon={ArrowRight01Icon}
        className="ms-auto -me-0.5 opacity-80 rtl:rotate-180"
      />
    </MenuSubTrigger>
  );
}

function DropdownMenuSubContent({
  className,
  align = "start",
  alignOffset = -5,
  side = "end",
  sideOffset = 0,
  ...props
}: React.ComponentProps<typeof MenuSubContent>) {
  return (
    <MenuSubContent
      align={align}
      alignOffset={alignOffset}
      side={side}
      sideOffset={sideOffset}
      className={cn(contentClass, className)}
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
};
