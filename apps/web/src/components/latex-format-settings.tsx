import { useEffect, useId, useRef } from "react";
import * as v from "valibot";

import { Checkbox } from "#/components/ui/checkbox";
import { Field, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import type { FormatSettings } from "#/lib/editor/latex/format";
import { formatSettingsSchema as settingsSchema } from "#/lib/settings/settings.schema";

export function LatexFormatSettingsFields({
  settings,
  onChange,
}: {
  settings: FormatSettings;
  onChange: (settings: FormatSettings) => void;
}) {
  const id = useId();
  const indentRef = useRef<HTMLInputElement>(null);
  const widthRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (
      indentRef.current &&
      indentRef.current.valueAsNumber !== settings.indent
    )
      indentRef.current.value = String(settings.indent);
  }, [settings.indent]);
  useEffect(() => {
    if (widthRef.current && widthRef.current.valueAsNumber !== settings.width)
      widthRef.current.value = String(settings.width);
  }, [settings.width]);
  return (
    <div className="flex flex-col gap-6">
      <Field>
        <FieldLabel htmlFor={`${id}-indent`}>Indent width</FieldLabel>
        <Input
          ref={indentRef}
          id={`${id}-indent`}
          type="number"
          min={1}
          max={8}
          defaultValue={settings.indent}
          onBlur={(event) => {
            if (
              !v.safeParse(
                settingsSchema.entries.indent,
                event.target.valueAsNumber,
              ).success
            )
              event.target.value = String(settings.indent);
          }}
          onChange={(event) => {
            const value = v.safeParse(
              settingsSchema.entries.indent,
              event.target.valueAsNumber,
            );
            if (value.success) onChange({ ...settings, indent: value.output });
          }}
        />
      </Field>
      <Field orientation="horizontal">
        <Checkbox
          id={`${id}-wrap`}
          checked={settings.wrap}
          onCheckedChange={(wrap) => onChange({ ...settings, wrap })}
        />
        <FieldLabel htmlFor={`${id}-wrap`}>Wrap long lines</FieldLabel>
      </Field>
      <Field>
        <FieldLabel htmlFor={`${id}-width`}>Maximum line width</FieldLabel>
        <Input
          ref={widthRef}
          id={`${id}-width`}
          type="number"
          min={40}
          max={200}
          defaultValue={settings.width}
          onBlur={(event) => {
            if (
              !v.safeParse(
                settingsSchema.entries.width,
                event.target.valueAsNumber,
              ).success
            )
              event.target.value = String(settings.width);
          }}
          disabled={!settings.wrap}
          onChange={(event) => {
            const value = v.safeParse(
              settingsSchema.entries.width,
              event.target.valueAsNumber,
            );
            if (value.success) onChange({ ...settings, width: value.output });
          }}
        />
      </Field>
    </div>
  );
}
