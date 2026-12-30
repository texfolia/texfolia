import {
  InputClear,
  InputGroup as InputGroupPrimitive,
} from "@ui-sdk/react/input";
import { SearchIcon, XIcon } from "lucide-react";
import type { ComponentProps } from "react";

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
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
        <SearchIcon aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupAddon align="inline-end">
        <InputClear aria-label="Clear" render={<InputGroupButton />}>
          <XIcon aria-hidden="true" />
        </InputClear>
      </InputGroupAddon>
    </InputGroupPrimitive>
  );
}
