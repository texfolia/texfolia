import {
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from "@ui-sdk/react/drawer";
import { X } from "lucide-react";
import type { ComponentProps } from "react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./drawer.module.css";

export { Drawer as Root } from "@ui-sdk/react/drawer";

export function Backdrop({
  className,
  ...props
}: StyledProps<typeof DrawerBackdrop>) {
  return (
    <DrawerBackdrop className={cn(styles.backdrop, className)} {...props} />
  );
}

export function Content({
  className,
  ...props
}: StyledProps<typeof DrawerContent>) {
  return <DrawerContent className={cn(styles.content, className)} {...props} />;
}

export function Header({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-header"
      className={cn(styles.header, className)}
      {...props}
    />
  );
}

export function Title({
  className,
  ...props
}: StyledProps<typeof DrawerTitle>) {
  return <DrawerTitle className={cn(styles.title, className)} {...props} />;
}

export function Body({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-body"
      className={cn(styles.body, className)}
      {...props}
    />
  );
}

export function Close({
  className,
  children = <X aria-hidden="true" />,
  ...props
}: StyledProps<typeof DrawerClose>) {
  return (
    <DrawerClose className={cn(styles.close, className)} {...props}>
      {children}
    </DrawerClose>
  );
}
