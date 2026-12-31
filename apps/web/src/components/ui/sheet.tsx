import { Cancel01Icon } from "@hugeicons/core-free-icons";
import {
  Dialog as Sheet,
  DialogBackdrop,
  DialogClose as SheetClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger as SheetTrigger,
} from "@ui-sdk/react/dialog";
import { cn } from "cn";
import * as React from "react";

import { Icon } from "#components/ui/icon.tsx";

import { Button } from "./button.tsx";
import { backdropClass, headerClass, titleClass } from "./dialog.tsx";

const sideClass = {
  bottom:
    "inset-x-0 bottom-0 max-h-[calc(100%-3rem)] border-t data-ending-style:translate-y-8 data-starting-style:translate-y-8",
  top: "inset-x-0 top-0 max-h-[calc(100%-3rem)] border-b data-ending-style:-translate-y-8 data-starting-style:-translate-y-8",
  left: "inset-y-0 left-0 h-full w-[calc(100%-3rem)] max-w-md border-r data-ending-style:-translate-x-8 data-starting-style:-translate-x-8",
  right:
    "inset-y-0 right-0 h-full w-[calc(100%-3rem)] max-w-md border-l data-ending-style:translate-x-8 data-starting-style:translate-x-8",
};

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  ...props
}: Omit<React.ComponentProps<typeof DialogContent>, "children"> & {
  children?: React.ReactNode;
  side?: keyof typeof sideClass;
  showCloseButton?: boolean;
}) {
  return (
    <>
      <DialogBackdrop className={backdropClass} />
      <DialogContent
        className={cn(
          "bg-popover text-popover-foreground fixed z-50 flex min-h-0 min-w-0 flex-col shadow-lg/5 transition-[opacity,translate] duration-200 ease-out not-dark:bg-clip-padding data-ending-style:opacity-0 data-starting-style:opacity-0",
          sideClass[side],
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <SheetClose
            aria-label="Close"
            render={
              <Button
                variant="ghost"
                size="icon"
                className="absolute end-2 top-2"
              />
            }
          >
            <Icon icon={Cancel01Icon} />
          </SheetClose>
        )}
      </DialogContent>
    </>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn(headerClass, className)}
      {...props}
    />
  );
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogTitle>) {
  return <DialogTitle className={cn(titleClass, className)} {...props} />;
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogDescription>) {
  return (
    <DialogDescription
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
};
