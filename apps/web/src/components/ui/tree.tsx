import type { ComponentProps } from "@solidjs/web";
import { TreeItemLabel as SdkTreeItemLabel } from "@ui-sdk/solid/tree";

import styles from "./tree.module.css";

export * from "@ui-sdk/solid/tree";

export function TreeItemLabel(props: ComponentProps<typeof SdkTreeItemLabel>) {
  return (
    <SdkTreeItemLabel
      {...props}
      class={(state) => [
        styles.label,
        typeof props.class === "function" ? props.class(state) : props.class,
      ]}
    />
  );
}
