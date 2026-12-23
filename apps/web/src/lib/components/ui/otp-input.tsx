import {
  OTPInput,
  OTPInputGroup,
  OTPInputSeparator,
  OTPInputSlot,
} from "@ui-sdk/react/otp-input";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./otp-input.module.css";

export function Root({ className, ...props }: StyledProps<typeof OTPInput>) {
  return <OTPInput className={cn(styles.root, className)} {...props} />;
}

export function Group({
  className,
  ...props
}: StyledProps<typeof OTPInputGroup>) {
  return <OTPInputGroup className={cn(styles.group, className)} {...props} />;
}

export function Slot({
  className,
  ...props
}: StyledProps<typeof OTPInputSlot>) {
  return <OTPInputSlot className={cn(styles.slot, className)} {...props} />;
}

export function Separator({
  className,
  ...props
}: StyledProps<typeof OTPInputSeparator>) {
  return (
    <OTPInputSeparator className={cn(styles.separator, className)} {...props} />
  );
}
