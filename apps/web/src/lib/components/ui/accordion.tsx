import {
  Accordion,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/react/accordion";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { cn, type StyledProps } from "./cn.ts";

import styles from "./accordion.module.css";

export function Root({ className, ...props }: StyledProps<typeof Accordion>) {
  return <Accordion className={cn(styles.accordion, className)} {...props} />;
}

export function Item({
  className,
  ...props
}: StyledProps<typeof AccordionItem>) {
  return <AccordionItem className={cn(styles.item, className)} {...props} />;
}

export function Header({
  className,
  ...props
}: StyledProps<typeof AccordionHeader>) {
  return (
    <AccordionHeader className={cn(styles.header, className)} {...props} />
  );
}

export function Trigger({
  className,
  children,
  ...props
}: StyledProps<typeof AccordionTrigger> & { children?: ReactNode }) {
  return (
    <AccordionTrigger className={cn(styles.trigger, className)} {...props}>
      <span>{children}</span>
      <ChevronDown className={styles.indicator} aria-hidden="true" />
    </AccordionTrigger>
  );
}

export function Panel({
  className,
  ...props
}: StyledProps<typeof AccordionPanel>) {
  return <AccordionPanel className={cn(styles.panel, className)} {...props} />;
}
