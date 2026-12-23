import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./toggle.module.css";

export function Root({
  variant = "default",
  size = "default",
  className,
  ...props
}: StyledProps<typeof Toggle> & {
  variant?: "default" | "outline";
  size?: "sm" | "default";
}) {
  return (
    <Toggle
      data-variant={variant}
      data-size={size}
      className={cn(styles.toggle, className)}
      {...props}
    />
  );
}

export function Group({
  className,
  ...props
}: StyledProps<typeof ToggleGroup>) {
  return <ToggleGroup className={cn(styles.group, className)} {...props} />;
}
