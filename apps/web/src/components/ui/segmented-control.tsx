import type { ComponentProps } from "@solidjs/web";
import { segmentedControl } from "@ui-sdk/core/segmented-control";
import { PartAttributesProvider } from "@ui-sdk/solid/primitive";
import {
  SegmentedControl as Root,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";

import styles from "~/styles/controls.module.css";

const slotClasses: Record<string, string | undefined> = {
  root: styles.segmented,
  item: styles.segmentedItem,
  indicator: styles.segmentedIndicator,
};

export type SegmentedControlProps = ComponentProps<typeof Root>;

export function SegmentedControl(props: SegmentedControlProps) {
  return (
    <PartAttributesProvider
      primitive={segmentedControl}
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

export { SegmentedControlIndicator, SegmentedControlItem };
