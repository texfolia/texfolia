import { Textarea as TextareaPrimitive } from "@ui-sdk/react/textarea";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./textarea.module.css";

export function Textarea({
  size = "default",
  className,
  textareaClassName,
  ...props
}: StyledProps<typeof TextareaPrimitive> & {
  size?: "sm" | "default";
  textareaClassName?: string;
}) {
  return (
    <span
      data-slot="textarea-control"
      data-size={size}
      className={cn(styles.control, className)}
    >
      <TextareaPrimitive
        className={cn(styles.textarea, textareaClassName)}
        {...props}
      />
    </span>
  );
}
