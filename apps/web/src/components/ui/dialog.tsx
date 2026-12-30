import { Cancel01Icon } from "@hugeicons/core-free-icons";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent as DialogContentPrimitive,
  DialogDescription as DialogDescriptionPrimitive,
  DialogTitle as DialogTitlePrimitive,
  DialogTrigger,
} from "@ui-sdk/react/dialog";
import { cn } from "cn";
import * as React from "react";

import { Icon } from "#components/ui/icon.tsx";

import { Button } from "./button.tsx";

// Alert dialogs and sheets share these.
const backdropClass =
  "fixed inset-0 z-50 bg-black/32 backdrop-blur-sm transition-opacity duration-200 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0";

// A quarter of the room is above it. On a phone it sits at the bottom.
const contentClass =
  "fixed inset-x-0 top-1/4 bottom-auto z-50 mx-auto my-0 flex max-h-[calc(100%-2rem)] min-h-0 w-[calc(100%-2rem)] min-w-0 max-w-lg origin-center -translate-y-1/4 flex-col overflow-visible rounded-2xl border bg-popover not-dark:bg-clip-padding text-popover-foreground shadow-lg/5 outline-none transition-[scale,opacity] duration-200 ease-out before:pointer-events-none before:absolute before:inset-0 before:rounded-[calc(var(--radius-2xl)-1px)] before:shadow-[0_1px_--theme(--color-black/4%)] data-ending-style:scale-98 data-ending-style:opacity-0 data-starting-style:scale-98 data-starting-style:opacity-0 dark:before:shadow-[0_-1px_--theme(--color-white/6%)] max-sm:top-auto max-sm:bottom-0 max-sm:w-full max-sm:max-w-none max-sm:origin-bottom max-sm:translate-y-0 max-sm:rounded-none max-sm:border-x-0 max-sm:border-b-0 max-sm:before:hidden";

const headerClass = "flex flex-col gap-2 p-6 max-sm:pb-4";

const footerClass =
  "flex flex-col-reverse gap-2 border-t bg-muted/72 px-6 py-4 sm:flex-row sm:justify-end sm:rounded-b-[calc(var(--radius-2xl)-1px)]";

const titleClass = "font-semibold text-xl leading-none";

function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: Omit<React.ComponentProps<typeof DialogContentPrimitive>, "children"> & {
  children?: React.ReactNode;
  showCloseButton?: boolean;
}) {
  return (
    <>
      <DialogBackdrop className={backdropClass} />
      <DialogContentPrimitive
        className={cn(contentClass, className)}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogClose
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
          </DialogClose>
        )}
      </DialogContentPrimitive>
    </>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        headerClass,
        "in-[[data-slot=dialog-content]:has([data-slot=dialog-panel])]:pb-3",
        className,
      )}
      {...props}
    />
  );
}

function DialogPanel({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-panel"
      className={cn(
        "min-h-0 flex-1 overflow-y-auto overscroll-contain p-6 in-[[data-slot=dialog-content]:has([data-slot=dialog-header])]:pt-1",
        className,
      )}
      {...props}
    />
  );
}

function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(footerClass, className)}
      {...props}
    />
  );
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogTitlePrimitive>) {
  return (
    <DialogTitlePrimitive className={cn(titleClass, className)} {...props} />
  );
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogDescriptionPrimitive>) {
  return (
    <DialogDescriptionPrimitive
      className={cn("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

export {
  backdropClass,
  contentClass,
  footerClass,
  headerClass,
  titleClass,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogTitle,
  DialogTrigger,
};
