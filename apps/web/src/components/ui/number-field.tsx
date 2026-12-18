import type { ComponentProps } from "@solidjs/web";
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@ui-sdk/solid/number-input";
import { omit } from "solid-js";

import styles from "./number-field.module.css";

type NumberFieldProps = Omit<
  ComponentProps<typeof NumberInput>,
  "children" | "class"
> & {
  class?: string;
  placeholder?: string;
  "aria-label"?: string;
};

export function NumberField(props: NumberFieldProps) {
  const rest = omit(props, "class", "placeholder", "aria-label");
  return (
    <NumberInput {...rest}>
      <NumberInputGroup
        class={props.class ? `${styles.group} ${props.class}` : styles.group}
      >
        <NumberInputDecrement aria-label="Decrease" />
        <NumberInputControl
          placeholder={props.placeholder}
          aria-label={props["aria-label"]}
        />
        <NumberInputIncrement aria-label="Increase" />
      </NumberInputGroup>
    </NumberInput>
  );
}
