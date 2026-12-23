import { Avatar, AvatarFallback } from "@ui-sdk/react/avatar";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./avatar.module.css";

export function Root({
  size = "default",
  className,
  ...props
}: StyledProps<typeof Avatar> & { size?: "xs" | "sm" | "default" | "lg" }) {
  return (
    <Avatar
      data-size={size}
      className={cn(styles.avatar, className)}
      {...props}
    />
  );
}

export function Fallback({
  className,
  ...props
}: StyledProps<typeof AvatarFallback>) {
  return (
    <AvatarFallback className={cn(styles.fallback, className)} {...props} />
  );
}
