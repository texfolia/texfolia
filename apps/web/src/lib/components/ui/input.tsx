import {
  Input as InputPrimitive,
  InputClear,
  InputGroup,
} from "@ui-sdk/react/input";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./input.module.css";

type InputProps = Omit<StyledProps<typeof InputPrimitive>, "size"> & {
  size?: "sm" | "default" | "lg";
  leading?: ReactNode;
  trailing?: ReactNode;
  clearable?: boolean;
  inputClassName?: string;
};

export function Input({
  size = "default",
  leading,
  trailing,
  clearable = false,
  className,
  inputClassName,
  ...props
}: InputProps) {
  if (!leading && !trailing && !clearable)
    return (
      <InputPrimitive
        data-size={size}
        className={cn(styles.standalone, className, inputClassName)}
        {...props}
      />
    );

  return (
    <InputGroup data-size={size} className={cn(styles.control, className)}>
      {leading && (
        <span className={styles.addon} aria-hidden="true">
          {leading}
        </span>
      )}
      <InputPrimitive className={cn(styles.input, inputClassName)} {...props} />
      {clearable && (
        <InputClear aria-label="Clear" className={styles.clear}>
          <X aria-hidden="true" />
        </InputClear>
      )}
      {trailing}
    </InputGroup>
  );
}
