import {
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { X } from "lucide-react";
import type { ComponentProps, CSSProperties } from "react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./dialog.module.css";

export { Dialog as Root } from "@ui-sdk/react/dialog";

export function Backdrop({
  className,
  ...props
}: StyledProps<typeof DialogBackdrop>) {
  return (
    <DialogBackdrop className={cn(styles.backdrop, className)} {...props} />
  );
}

export function Content({
  width,
  className,
  ...props
}: StyledProps<typeof DialogContent> & { width?: string }) {
  return (
    <DialogContent
      className={cn(styles.content, styles.fromTop, className)}
      style={width ? ({ "--dialog-width": width } as CSSProperties) : undefined}
      {...props}
    />
  );
}

export function Header({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(styles.header, className)}
      {...props}
    />
  );
}

export function Title({
  className,
  ...props
}: StyledProps<typeof DialogTitle>) {
  return <DialogTitle className={cn(styles.title, className)} {...props} />;
}

export function Description({
  className,
  ...props
}: StyledProps<typeof DialogDescription>) {
  return (
    <DialogDescription
      className={cn(styles.description, className)}
      {...props}
    />
  );
}

export function Body({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-body"
      className={cn(styles.body, className)}
      {...props}
    />
  );
}

export function Footer({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(styles.footer, className)}
      {...props}
    />
  );
}

export function Close({
  className,
  children = <X aria-hidden="true" />,
  ...props
}: StyledProps<typeof DialogClose>) {
  return (
    <DialogClose className={cn(styles.close, className)} {...props}>
      {children}
    </DialogClose>
  );
}
