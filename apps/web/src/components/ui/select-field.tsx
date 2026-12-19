import { Field, FieldLabel, FieldDescription } from "@ui-sdk/solid/field";
import { For, Show } from "solid-js";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

import styles from "./select-field.module.css";

export function SelectField(props: {
  name: string;
  label: string;
  description?: string;
  class?: string;
  choices: { value: string; label: string }[];
  initial?: string;
  disabled?: boolean;
}) {
  return (
    <Field class={props.class ?? styles.field}>
      <div class={styles.label}>
        <FieldLabel>{props.label}</FieldLabel>
        <Show when={props.description}>
          <FieldDescription>{props.description}</FieldDescription>
        </Show>
      </div>
      <Select
        name={props.name}
        defaultValue={props.initial}
        items={props.choices}
        disabled={props.disabled}
      >
        <SelectTrigger>
          <SelectValue placeholder="Choose one" />
        </SelectTrigger>
        <SelectContent class={styles.options}>
          <For each={props.choices}>
            {(choice) => (
              <SelectItem value={choice.value}>{choice.label}</SelectItem>
            )}
          </For>
        </SelectContent>
      </Select>
    </Field>
  );
}
