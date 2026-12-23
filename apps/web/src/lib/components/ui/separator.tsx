import { Separator as SeparatorPrimitive } from "@ui-sdk/react/separator";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./separator.module.css";

export function Separator({
  className,
  decorative = true,
  ...props
}: StyledProps<typeof SeparatorPrimitive>) {
  return (
    <SeparatorPrimitive
      decorative={decorative}
      className={cn(styles.separator, className)}
      {...props}
    />
  );
}
