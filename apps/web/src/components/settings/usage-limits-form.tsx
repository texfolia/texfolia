import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ComponentProps, FormEvent } from "react";

import { Message } from "#components/message.tsx";
import { SettingsSection } from "#components/settings/settings-ui.tsx";
import { Button } from "#components/ui/button.tsx";
import { Field, FieldLabel } from "#components/ui/field.tsx";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "#components/ui/input-group.tsx";
import { gibibyte, hour, nanosPerUsd } from "#lib/billing/pricing.ts";
import {
  MAX_AI_USD,
  saveUsageLimits,
  type Usage,
} from "#lib/billing/usage.functions.ts";
import { navigationQuery } from "#lib/projects/projects.functions.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

/** What a field shows of a stored limit, and what it stores. */
const inUnits = (limit: number | null | undefined, unit: number) =>
  limit == null ? "" : String(Number((limit / unit).toFixed(2)));
function ofUnits(form: FormData, name: string, unit: number) {
  const text = String(form.get(name)).trim();
  return text ? Math.round(Number(text) * unit) : null;
}

export function UsageLimitsForm({
  organizationId,
  limits,
}: Pick<Usage, "organizationId" | "limits">) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (form: FormData) =>
      saveUsageLimits({
        data: {
          organizationId,
          limits: {
            aiNanos: ofUnits(form, "ai", nanosPerUsd),
            compileSeconds: ofUnits(form, "compile", hour),
            storageBytes: ofUnits(form, "storage", gibibyte),
          },
        },
      }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["usage"] }),
        queryClient.invalidateQueries({ queryKey: navigationQuery.queryKey }),
      ]),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(new FormData(event.currentTarget));
  }

  return (
    <SettingsSection title="Limits" description="Leave blank for no limit.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <LimitField
            label="AI per month"
            unit="USD"
            name="ai"
            max={MAX_AI_USD}
            defaultValue={inUnits(limits.aiNanos, nanosPerUsd)}
          />
          <LimitField
            label="Compile time per month"
            unit="hours"
            name="compile"
            defaultValue={inUnits(limits.compileSeconds, hour)}
          />
          <LimitField
            label="Storage"
            unit="GB"
            name="storage"
            defaultValue={inUnits(limits.storageBytes, gibibyte)}
          />
        </div>
        <div className="flex items-start gap-3">
          <Button type="submit" loading={save.isPending}>
            Save limits
          </Button>
          <Message variant="error">
            {save.error &&
              requestErrorMessage(save.error, "Could not save the limits.")}
          </Message>
          <Message variant="success">
            {save.isSuccess && "Limits saved."}
          </Message>
        </div>
      </form>
    </SettingsSection>
  );
}

function LimitField({
  label,
  unit,
  ...props
}: ComponentProps<typeof InputGroupInput> & { label: string; unit: string }) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <InputGroup>
        <InputGroupInput type="number" min="0" step="any" {...props} />
        <InputGroupAddon align="inline-end">
          <InputGroupText>{unit}</InputGroupText>
        </InputGroupAddon>
      </InputGroup>
    </Field>
  );
}
