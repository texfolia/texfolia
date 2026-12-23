import { Switch as SwitchPrimitive, SwitchThumb } from "@ui-sdk/react/switch";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./switch.module.css";

export function Switch({
  className,
  ...props
}: StyledProps<typeof SwitchPrimitive>) {
  return (
    <SwitchPrimitive className={cn(styles.switch, className)} {...props}>
      <SwitchThumb className={styles.thumb} />
    </SwitchPrimitive>
  );
}
