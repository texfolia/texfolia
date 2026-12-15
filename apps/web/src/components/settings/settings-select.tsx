import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { For } from "solid-js";

import { SettingsItem } from "~/components/settings/settings-frame";

export function SettingsSelect(props: {
  name: string;
  label: string;
  description?: string;
  current: string;
  disabled?: boolean;
  options: { value: string; label: string }[];
}) {
  return (
    <SettingsItem label={props.label} description={props.description}>
      <Select
        name={props.name}
        defaultValue={props.current}
        items={props.options}
        disabled={props.disabled}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent class="z-50 max-h-64 max-w-[calc(100vw-2rem)] overflow-y-auto">
          <For each={props.options}>
            {(entry) => (
              <SelectItem value={entry.value}>{entry.label}</SelectItem>
            )}
          </For>
        </SelectContent>
      </Select>
    </SettingsItem>
  );
}
