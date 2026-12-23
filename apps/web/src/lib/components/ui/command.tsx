import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandGroupLabel,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@ui-sdk/react/command";
import { Search } from "lucide-react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./command.module.css";

export function Root({ className, ...props }: StyledProps<typeof Command>) {
  return <Command className={cn(styles.command, className)} {...props} />;
}

export function Input({
  className,
  ...props
}: StyledProps<typeof CommandInput>) {
  return (
    <div className={styles.inputWrap}>
      <Search className={styles.inputIcon} aria-hidden="true" />
      <CommandInput className={cn(styles.input, className)} {...props} />
    </div>
  );
}

export function List({ className, ...props }: StyledProps<typeof CommandList>) {
  return <CommandList className={cn(styles.list, className)} {...props} />;
}

export function Empty({
  className,
  ...props
}: StyledProps<typeof CommandEmpty>) {
  return <CommandEmpty className={cn(styles.empty, className)} {...props} />;
}

export function Group({
  className,
  ...props
}: StyledProps<typeof CommandGroup>) {
  return <CommandGroup className={cn(styles.group, className)} {...props} />;
}

export function GroupLabel({
  className,
  ...props
}: StyledProps<typeof CommandGroupLabel>) {
  return (
    <CommandGroupLabel
      className={cn(styles.groupLabel, className)}
      {...props}
    />
  );
}

export function Item({ className, ...props }: StyledProps<typeof CommandItem>) {
  return <CommandItem className={cn(styles.item, className)} {...props} />;
}

export function Shortcut({
  className,
  ...props
}: StyledProps<typeof CommandShortcut>) {
  return (
    <CommandShortcut className={cn(styles.shortcut, className)} {...props} />
  );
}
