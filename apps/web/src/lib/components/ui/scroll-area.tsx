import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./scroll-area.module.css";

export function Root({ className, ...props }: StyledProps<typeof ScrollArea>) {
  return <ScrollArea className={cn(styles.root, className)} {...props} />;
}

export function Viewport({
  className,
  ...props
}: StyledProps<typeof ScrollAreaViewport>) {
  return (
    <ScrollAreaViewport className={cn(styles.viewport, className)} {...props} />
  );
}

export function Scrollbar({
  className,
  ...props
}: StyledProps<typeof ScrollAreaScrollbar>) {
  return (
    <ScrollAreaScrollbar className={cn(styles.scrollbar, className)} {...props}>
      <ScrollAreaThumb className={styles.thumb} />
    </ScrollAreaScrollbar>
  );
}

export function Content({
  className,
  ...props
}: StyledProps<typeof ScrollAreaContent>) {
  return (
    <ScrollAreaContent className={cn(styles.content, className)} {...props} />
  );
}
