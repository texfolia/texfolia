import type { ComponentProps } from "react";

import { Field, FieldLabel } from "#components/ui/field.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "#components/ui/input-group.tsx";

/** A required amount in whole US dollars. */
export function UsdField({
  label,
  ...props
}: ComponentProps<typeof InputGroupInput> & { label: string }) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput type="number" step="1" required {...props} />
        <InputGroupAddon align="inline-end">
          <InputGroupText>USD</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
    </Field>
  );
}
