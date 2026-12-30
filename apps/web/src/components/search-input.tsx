import { Cancel01Icon, Search01Icon } from "@hugeicons/core-free-icons";
import {
  InputClear,
  InputGroup as InputGroupPrimitive,
} from "@ui-sdk/react/input";
import type { ComponentProps } from "react";

import { Icon } from "#components/ui/icon.tsx";

import { Button } from "./ui/button.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "./ui/input-group.tsx";

/** An input for searching, with a button that empties it. */
export function SearchInput({
  className,
  ...props
}: Omit<ComponentProps<typeof InputGroupInput>, "className"> & {
  className?: string;
}) {
  return (
    <InputGroupPrimitive render={<InputGroup />} className={className}>
      <InputGroupInput {...props} />
      <InputGroupAddon>
        <Icon icon={Search01Icon} />
      </InputGroupAddon>
      <InputGroupAddon align="inline-end">
        <InputClear
          aria-label="Clear"
          render={<Button variant="ghost" size="icon-xs" />}
        >
          <Icon icon={Cancel01Icon} />
        </InputClear>
      </InputGroupAddon>
    </InputGroupPrimitive>
  );
}
