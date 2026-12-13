import {
  Select,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { For } from "solid-js";

export function SelectField(props: {
  name: string;
  label: string;
  choices: { value: string; label: string }[];
  initial?: string;
  disabled?: boolean;
}) {
  return (
    <div class="grid gap-1">
      <Select
        name={props.name}
        defaultValue={props.initial}
        items={props.choices}
        disabled={props.disabled}
      >
        <SelectLabel>{props.label}</SelectLabel>
        <SelectTrigger class="secondary">
          <SelectValue placeholder="Choose one" />
        </SelectTrigger>
        <SelectContent class="border-control bg-background text-foreground z-50 max-h-64 overflow-auto rounded border p-2 shadow">
          <For each={props.choices}>
            {(choice) => (
              <SelectItem
                class="data-highlighted:bg-muted cursor-default px-2 py-1"
                value={choice.value}
              >
                {choice.label}
              </SelectItem>
            )}
          </For>
        </SelectContent>
      </Select>
    </div>
  );
}
