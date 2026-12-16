import type { ComponentProps } from "@solidjs/web";
import { accordion } from "@ui-sdk/core/accordion";
import {
  Accordion as Root,
  AccordionHeader,
  AccordionItem,
  AccordionPanel,
  AccordionTrigger,
} from "@ui-sdk/solid/accordion";
import { PartAttributesProvider } from "@ui-sdk/solid/primitive";

import styles from "~/styles/controls.module.css";

const slotClasses: Record<string, string | undefined> = {
  root: styles.accordion,
  trigger: styles.accordionTrigger,
  panel: styles.accordionPanel,
};

export type AccordionProps = ComponentProps<typeof Root>;

export function Accordion(props: AccordionProps) {
  return (
    <PartAttributesProvider
      primitive={accordion}
      attributes={(slot, partProps) => {
        const extra = slotClasses[slot];
        return extra
          ? { ...partProps, class: [extra, partProps.class] }
          : partProps;
      }}
    >
      <Root {...props} />
    </PartAttributesProvider>
  );
}

export { AccordionHeader, AccordionItem, AccordionPanel, AccordionTrigger };
