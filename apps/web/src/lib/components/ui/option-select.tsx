import * as Select from "./select.tsx";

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
  size?: "sm" | "default";
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  "aria-label": string;
}) {
  return (
    <Select.Root
      items={[...options]}
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        const chosen = options.find((option) => option.value === next);
        if (chosen && next !== value) onValueChange(chosen.value);
      }}
    >
      <Select.Trigger size={size} aria-label={label} className={className}>
        <Select.SizedValue
          labels={options.map(({ label }) => label)}
          placeholder={placeholder}
        />
      </Select.Trigger>
      <Select.Content>
        {options.map((option) => (
          <Select.Item
            key={option.value}
            value={option.value}
            label={option.label}
          >
            {option.label}
          </Select.Item>
        ))}
      </Select.Content>
    </Select.Root>
  );
}
