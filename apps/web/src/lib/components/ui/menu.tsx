import {
  MenuContent,
  MenuGroupLabel,
  MenuItem,
  MenuSeparator,
} from "@ui-sdk/react/menu";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./menu.module.css";

export {
  MenuContextTrigger as ContextTrigger,
  MenuGroup as Group,
  Menu as Root,
  MenuTrigger as Trigger,
} from "@ui-sdk/react/menu";

export function Content({
  className,
  ...props
}: StyledProps<typeof MenuContent>) {
  return <MenuContent className={cn(styles.content, className)} {...props} />;
}

export function Item({
  variant,
  className,
  ...props
}: StyledProps<typeof MenuItem> & { variant?: "destructive" }) {
  return (
    <MenuItem
      data-variant={variant}
      className={cn(styles.item, className)}
      {...props}
    />
  );
}

export function GroupLabel({
  className,
  ...props
}: StyledProps<typeof MenuGroupLabel>) {
  return (
    <MenuGroupLabel className={cn(styles.groupLabel, className)} {...props} />
  );
}

export function Separator({
  className,
  ...props
}: StyledProps<typeof MenuSeparator>) {
  return (
    <MenuSeparator className={cn(styles.separator, className)} {...props} />
  );
}
