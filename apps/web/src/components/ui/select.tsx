import { Tick02Icon, UnfoldMoreIcon } from "@hugeicons/core-free-icons";
import * as SelectPrimitive from "@ui-sdk/react/select";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";
import * as React from "react";

import { Icon } from "#components/ui/icon.tsx";

const Select = SelectPrimitive.Select;

function SelectGroup(
  props: React.ComponentProps<typeof SelectPrimitive.SelectGroup>,
) {
  return <SelectPrimitive.SelectGroup {...props} />;
}

function SelectValue({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectValue>) {
  return (
    <SelectPrimitive.SelectValue
      className={cn(
        "data-placeholder:text-muted-foreground flex flex-1 items-center gap-2 truncate text-left",
        className,
      )}
      {...props}
    />
  );
}

const selectTriggerVariants = cva(
  "border-input bg-background text-foreground ring-ring/24 focus-visible:border-ring aria-invalid:border-destructive/36 focus-visible:aria-invalid:border-destructive/64 focus-visible:aria-invalid:ring-destructive/16 dark:bg-input/32 dark:aria-invalid:ring-destructive/24 relative inline-flex min-h-9 w-full min-w-36 items-center justify-between gap-2 rounded-lg border px-[calc(--spacing(3)-1px)] text-left text-base shadow-xs/5 transition-shadow outline-none select-none not-dark:bg-clip-padding before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-lg)-1px)] not-data-disabled:not-focus-visible:not-aria-invalid:not-aria-expanded:before:shadow-[0_1px_--theme(--color-black/4%)] focus-visible:ring-[3px] data-disabled:pointer-events-none data-disabled:opacity-64 sm:min-h-8 sm:text-sm dark:not-data-disabled:not-focus-visible:not-aria-invalid:not-aria-expanded:before:shadow-[0_-1px_--theme(--color-white/6%)] pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='opacity-'])]:opacity-80 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [[data-disabled],:focus-visible,[aria-invalid],[aria-expanded=true]]:shadow-none",
  {
    variants: {
      size: {
        default: "",
        lg: "min-h-10 sm:min-h-9",
        sm: "min-h-8 gap-1.5 px-[calc(--spacing(2.5)-1px)] sm:min-h-7",
        xs: "min-h-7 gap-1 rounded-md px-[calc(--spacing(2)-1px)] text-sm before:rounded-[calc(var(--radius-md)-1px)] sm:min-h-6 sm:text-xs",
      },
    },
    defaultVariants: {
      size: "default",
    },
  },
);

function SelectTrigger({
  className,
  size,
  children,
  ...props
}: Omit<
  React.ComponentProps<typeof SelectPrimitive.SelectTrigger>,
  "children"
> &
  VariantProps<typeof selectTriggerVariants> & {
    children?: React.ReactNode;
  }) {
  return (
    <SelectPrimitive.SelectTrigger
      className={cn(selectTriggerVariants({ size }), className)}
      {...props}
    >
      {children}
      <Icon
        icon={UnfoldMoreIcon}
        className="-me-1 size-4.5 opacity-80 sm:size-4"
      />
    </SelectPrimitive.SelectTrigger>
  );
}

function SelectContent({
  className,
  side = "bottom",
  sideOffset = 4,
  align = "start",
  alignItemWithTrigger = true,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectContent>) {
  return (
    <SelectPrimitive.SelectContent
      side={side}
      sideOffset={sideOffset}
      align={align}
      alignItemWithTrigger={alignItemWithTrigger}
      className={cn(
        "bg-popover text-foreground max-h-(--available-height) min-w-(--anchor-width) origin-(--transform-origin) overflow-y-auto overscroll-none rounded-lg border p-1 shadow-lg/5 outline-none not-dark:bg-clip-padding",
        className,
      )}
      {...props}
    />
  );
}

function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectGroupLabel>) {
  return (
    <SelectPrimitive.SelectGroupLabel
      className={cn(
        "text-muted-foreground px-2 py-1.5 text-xs font-medium",
        className,
      )}
      {...props}
    />
  );
}

function SelectItem({
  className,
  children,
  ...props
}: Omit<React.ComponentProps<typeof SelectPrimitive.SelectItem>, "children"> & {
  children?: React.ReactNode;
}) {
  return (
    <SelectPrimitive.SelectItem
      className={cn(
        "data-highlighted:bg-accent data-highlighted:text-accent-foreground grid min-h-8 cursor-default grid-cols-[1rem_minmax(0,1fr)] items-center gap-2 rounded-sm py-1 ps-2 pe-4 text-base outline-none select-none data-disabled:pointer-events-none data-disabled:opacity-64 sm:min-h-7 sm:text-sm [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      <SelectPrimitive.SelectItemIndicator className="col-start-1">
        <Icon icon={Tick02Icon} />
      </SelectPrimitive.SelectItemIndicator>
      <SelectPrimitive.SelectItemText className="col-start-2 flex min-w-0 items-center gap-2 wrap-anywhere">
        {/* SelectItemText renders text only. Pass anything else as a function so it renders as written. */}
        {typeof children === "string" ? children : () => children}
      </SelectPrimitive.SelectItemText>
    </SelectPrimitive.SelectItem>
  );
}

function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.SelectSeparator>) {
  return (
    <SelectPrimitive.SelectSeparator
      className={cn("bg-border mx-2 my-1 h-px", className)}
      {...props}
    />
  );
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
};
