import { cn } from "cn";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select.tsx";

export type Option<Value extends string> = { value: Value; label: string };

/** Options from a record of labels, in its order. */
export const optionsOf = <Value extends string>(
  labels: Readonly<Record<Value, string>>,
) =>
  Object.entries<string>(labels).map(([value, label]) => ({
    value: value as Value,
    label,
  }));

/**
 * A select whose options are plain text. Like a native one it is as wide as its
 * longest option, so choosing another does not move what is next to it.
 */
export function OptionSelect<Value extends string>({
  options,
  value,
  onValueChange,
  size,
  placeholder,
  disabled,
  className,
  "aria-label": label,
}: {
  options: readonly Option<Value>[];
  value: Value;
  onValueChange: (value: Value) => void;
  size?: "xs" | "sm" | "default";
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  "aria-label": string;
}) {
  return (
    <Select
      items={[...options]}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const chosen = options.find((option) => option.value === next);
        if (chosen && next !== value) onValueChange(chosen.value);
      }}
    >
      <SelectTrigger
        size={size}
        aria-label={label}
        className={cn("w-fit min-w-0", className)}
      >
        <span
          data-labels={options.map(({ label }) => label).join("\n")}
          className="grid min-w-0 after:invisible after:h-0 after:overflow-hidden after:whitespace-pre after:content-[attr(data-labels)]"
        >
          <SelectValue placeholder={placeholder} />
        </span>
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem
            key={option.value}
            value={option.value}
            label={option.label}
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
