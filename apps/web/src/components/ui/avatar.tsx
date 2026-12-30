import {
  Avatar as AvatarRoot,
  AvatarFallback as AvatarFallbackPrimitive,
  AvatarImage as AvatarImagePrimitive,
} from "@ui-sdk/react/avatar";
import { cn } from "cn";
import * as React from "react";

function Avatar({
  className,
  ...props
}: React.ComponentProps<typeof AvatarRoot>) {
  return (
    <AvatarRoot
      className={cn(
        "relative isolate inline-flex size-(--avatar-size,--spacing(8)) shrink-0 items-center justify-center overflow-hidden rounded-full align-middle text-[calc(var(--avatar-size,--spacing(8))*0.375)]/none font-medium select-none",
        className,
      )}
      {...props}
    />
  );
}

function AvatarImage({
  className,
  ...props
}: React.ComponentProps<typeof AvatarImagePrimitive>) {
  return (
    <AvatarImagePrimitive
      className={cn(
        "absolute inset-0 z-10 size-full rounded-[inherit] object-cover",
        className,
      )}
      {...props}
    />
  );
}

function AvatarFallback({
  className,
  ...props
}: React.ComponentProps<typeof AvatarFallbackPrimitive>) {
  return (
    <AvatarFallbackPrimitive
      className={cn(
        "bg-border absolute inset-0 flex size-full items-center justify-center rounded-[inherit]",
        className,
      )}
      {...props}
    />
  );
}

export { Avatar, AvatarImage, AvatarFallback };
