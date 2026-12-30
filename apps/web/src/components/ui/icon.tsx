import {
  HugeiconsIcon,
  type HugeiconsIconProps,
  type IconSvgElement,
} from "@hugeicons/react";

export type { IconSvgElement };

/** An icon beside text, or in a control that has a name of its own. */
export function Icon(props: HugeiconsIconProps) {
  return <HugeiconsIcon aria-hidden="true" strokeWidth={1.75} {...props} />;
}
