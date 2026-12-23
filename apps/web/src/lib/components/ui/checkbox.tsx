import {
  Checkbox as CheckboxPrimitive,
  CheckboxIndicator,
} from "@ui-sdk/react/checkbox";
import { Check, Minus } from "lucide-react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./checkbox.module.css";

export function Checkbox({
  className,
  ...props
}: StyledProps<typeof CheckboxPrimitive>) {
  return (
    <CheckboxPrimitive className={cn(styles.checkbox, className)} {...props}>
      <CheckboxIndicator className={styles.indicator}>
        {({ indeterminate }) =>
          indeterminate ? (
            <Minus aria-hidden="true" />
          ) : (
            <Check aria-hidden="true" />
          )
        }
      </CheckboxIndicator>
    </CheckboxPrimitive>
  );
}
