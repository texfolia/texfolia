import * as NavigationMenuPrimitive from "@ui-sdk/react/navigation-menu";
import { cn } from "cn";
import type { ComponentProps } from "react";

import styles from "./navigation-menu.module.css";

export function NavigationMenu({
  className,
  ...props
}: ComponentProps<typeof NavigationMenuPrimitive.NavigationMenu>) {
  return (
    <NavigationMenuPrimitive.NavigationMenu
      className={cn(styles.navigation, className)}
      {...props}
    />
  );
}

export function NavigationMenuList({
  className,
  ...props
}: ComponentProps<typeof NavigationMenuPrimitive.NavigationMenuList>) {
  return (
    <NavigationMenuPrimitive.NavigationMenuList
      className={cn(styles.list, className)}
      {...props}
    />
  );
}

export function NavigationMenuItem({
  className,
  ...props
}: ComponentProps<typeof NavigationMenuPrimitive.NavigationMenuItem>) {
  return (
    <NavigationMenuPrimitive.NavigationMenuItem
      className={cn(styles.item, className)}
      {...props}
    />
  );
}

export function NavigationMenuTrigger({
  className,
  ...props
}: ComponentProps<typeof NavigationMenuPrimitive.NavigationMenuTrigger>) {
  return (
    <NavigationMenuPrimitive.NavigationMenuTrigger
      className={cn(styles.trigger, className)}
      {...props}
    />
  );
}

export function NavigationMenuIndicator({
  className,
  ...props
}: ComponentProps<typeof NavigationMenuPrimitive.NavigationMenuIndicator>) {
  return (
    <NavigationMenuPrimitive.NavigationMenuIndicator
      className={cn(styles.indicator, styles.highlight, className)}
      {...props}
    />
  );
}

export function NavigationMenuContent({
  className,
  ...props
}: ComponentProps<typeof NavigationMenuPrimitive.NavigationMenuContent>) {
  return (
    <NavigationMenuPrimitive.NavigationMenuContent
      className={cn(styles.content, className)}
      {...props}
    />
  );
}

const linkClasses = {
  top: styles.link,
  panel: cn(styles.panelLink, styles.highlight),
  footer: cn(styles.footerLink, styles.highlight),
};

export function NavigationMenuLink({
  variant = "top",
  className,
  ...props
}: ComponentProps<typeof NavigationMenuPrimitive.NavigationMenuLink> & {
  variant?: keyof typeof linkClasses;
}) {
  return (
    <NavigationMenuPrimitive.NavigationMenuLink
      className={cn(linkClasses[variant], className)}
      {...props}
    />
  );
}

export function NavigationMenuViewport({
  className,
  ...props
}: ComponentProps<typeof NavigationMenuPrimitive.NavigationMenuViewport>) {
  return (
    <NavigationMenuPrimitive.NavigationMenuViewport
      className={cn(styles.viewport, className)}
      {...props}
    />
  );
}
