import {
  AlertDialogBackdrop,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import type { ComponentProps } from "react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./alert-dialog.module.css";

export {
  AlertDialogClose as Close,
  AlertDialog as Root,
  AlertDialogTrigger as Trigger,
} from "@ui-sdk/react/alert-dialog";

export function Backdrop({
  className,
  ...props
}: StyledProps<typeof AlertDialogBackdrop>) {
  return (
    <AlertDialogBackdrop
      className={cn(styles.backdrop, className)}
      {...props}
    />
  );
}

export function Content({
  className,
  ...props
}: StyledProps<typeof AlertDialogContent>) {
  return (
    <AlertDialogContent className={cn(styles.content, className)} {...props} />
  );
}

export function Header({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn(styles.header, className)}
      {...props}
    />
  );
}

export function Title({
  className,
  ...props
}: StyledProps<typeof AlertDialogTitle>) {
  return (
    <AlertDialogTitle className={cn(styles.title, className)} {...props} />
  );
}

export function Description({
  className,
  ...props
}: StyledProps<typeof AlertDialogDescription>) {
  return (
    <AlertDialogDescription
      className={cn(styles.description, className)}
      {...props}
    />
  );
}

export function Footer({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(styles.footer, className)}
      {...props}
    />
  );
}
