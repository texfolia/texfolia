import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuIndicator,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
  NavigationMenuViewport,
} from "@ui-sdk/react/navigation-menu";

import { cn, type StyledProps } from "./cn.ts";

import button from "./button.module.css";
import styles from "./navigation-menu.module.css";

export function Root({
  className,
  ...props
}: StyledProps<typeof NavigationMenu>) {
  return (
    <NavigationMenu className={cn(styles.navigation, className)} {...props} />
  );
}

export function List({
  className,
  ...props
}: StyledProps<typeof NavigationMenuList>) {
  return (
    <NavigationMenuList className={cn(styles.list, className)} {...props} />
  );
}

export function Item({
  className,
  ...props
}: StyledProps<typeof NavigationMenuItem>) {
  return (
    <NavigationMenuItem className={cn(styles.item, className)} {...props} />
  );
}

export function Trigger({
  className,
  ...props
}: StyledProps<typeof NavigationMenuTrigger>) {
  return (
    <NavigationMenuTrigger
      className={cn(styles.trigger, className)}
      {...props}
    />
  );
}

export function Indicator({
  className,
  ...props
}: StyledProps<typeof NavigationMenuIndicator>) {
  return (
    <NavigationMenuIndicator
      className={cn(styles.indicator, button.outlineHighlight, className)}
      {...props}
    />
  );
}

export function Content({
  className,
  ...props
}: StyledProps<typeof NavigationMenuContent>) {
  return (
    <NavigationMenuContent
      className={cn(styles.content, className)}
      {...props}
    />
  );
}

const linkClasses = {
  top: styles.link,
  panel: cn(styles.panelLink, button.outlineHighlight),
  footer: cn(styles.footerLink, button.outlineHighlight),
};

export function Link({
  variant = "top",
  className,
  ...props
}: StyledProps<typeof NavigationMenuLink> & {
  variant?: keyof typeof linkClasses;
}) {
  return (
    <NavigationMenuLink
      className={cn(linkClasses[variant], className)}
      {...props}
    />
  );
}

export function Viewport({
  className,
  ...props
}: StyledProps<typeof NavigationMenuViewport>) {
  return (
    <NavigationMenuViewport
      className={cn(styles.viewport, className)}
      {...props}
    />
  );
}
