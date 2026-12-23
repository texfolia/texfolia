import { Field, FieldDescription, FieldLabel } from "@ui-sdk/react/field";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./field.module.css";

export function Root({ className, ...props }: StyledProps<typeof Field>) {
  return <Field className={cn(styles.field, className)} {...props} />;
}

export function Label({ className, ...props }: StyledProps<typeof FieldLabel>) {
  return <FieldLabel className={cn(styles.label, className)} {...props} />;
}

export function Description({
  className,
  ...props
}: StyledProps<typeof FieldDescription>) {
  return (
    <FieldDescription
      className={cn(styles.description, className)}
      {...props}
    />
  );
}
