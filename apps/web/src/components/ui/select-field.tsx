import { Field, FieldLabel, FieldDescription } from "@ui-sdk/solid/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { For, Show } from "solid-js";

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
    <Field class={props.class ?? "grid gap-1"}>
      <div class="min-w-0">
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
        <SelectContent class="z-50 max-h-64 max-w-[calc(100vw-2rem)] overflow-y-auto">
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
