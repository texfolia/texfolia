import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { FormEvent } from "react";
import * as v from "valibot";

import { LocalDate } from "#components/local-date.tsx";
import { Message } from "#components/message.tsx";
import { OptionSelect } from "#components/option-select.tsx";
import {
  SettingsPage,
  SettingsSection,
} from "#components/settings/settings-ui.tsx";
import { Button } from "#components/ui/button.tsx";
import { Field, FieldLabel } from "#components/ui/field.tsx";
import { Input } from "#components/ui/input.tsx";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "#components/ui/table.tsx";
import {
  MAX_AI_USD,
  saveUsageLimits,
  usageQuery,
} from "#lib/billing/usage.functions.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

export const Route = createFileRoute("/_app/settings/usage/")({
  validateSearch: v.object({
    organizationId: v.optional(v.fallback(v.string(), "")),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ context: { queryClient }, deps }) =>
    queryClient.ensureQueryData(usageQuery(deps.organizationId)),
  head: () => ({ meta: [{ title: "Usage | Texfolia" }] }),
  component: UsagePage,
});

type Limits = Awaited<
  ReturnType<NonNullable<ReturnType<typeof usageQuery>["queryFn"]>>
>["limits"];

function UsagePage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const usage = useSuspenseQuery(usageQuery(search.organizationId)).data;
  const { organizationId, organizations, entries } = usage;
  const exported = organizationId
    ? `?${new URLSearchParams({ organizationId })}`
    : "";

  return (
    <SettingsPage
      title="Usage"
      description={`Storage above the included allowance is ${usage.storageRate} per GB-month, prorated by time stored.`}
      actions={
        <>
          <Button
            variant="outline"
            render={<Link to="/settings/usage/runs">AI runs</Link>}
          />
          <Button
            variant="outline"
            render={<a href={`/api/usage/export${exported}`}>Export CSV</a>}
          />
        </>
      }
    >
      {organizationId && organizations.length > 1 && (
        <Field>
          <FieldLabel>Organization</FieldLabel>
          <div>
            <OptionSelect
              aria-label="Organization"
              options={organizations.map(({ id, name }) => ({
                value: id,
                label: name,
              }))}
              value={organizationId}
              onValueChange={(organizationId) =>
                navigate({ search: { organizationId } })
              }
            />
          </div>
        </Field>
      )}

      {organizationId && usage.canManage && (
        <LimitsForm
          key={organizationId}
          organizationId={organizationId}
          limits={usage.limits}
        />
      )}

      <SettingsSection title="Activity log" flush>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead>Meter</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={4}
                  className="text-muted-foreground p-6 text-center text-[0.8125rem]"
                >
                  No usage recorded yet.
                </TableCell>
              </TableRow>
            )}
            {entries.map((entry) => (
              <TableRow key={entry.id}>
                <TableCell className="text-muted-foreground text-[0.8125rem] tabular-nums">
                  <LocalDate value={entry.createdAt} show="time" />
                </TableCell>
                <TableCell className="capitalize">{entry.kind}</TableCell>
                <TableCell className="capitalize">
                  {entry.meter ?? "—"}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  ${entry.amountUsd}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </SettingsSection>
    </SettingsPage>
  );
}

const numberOf = (form: FormData, name: string) => {
  const text = String(form.get(name)).trim();
  return text ? Number(text) : null;
};

function LimitsForm({
  organizationId,
  limits,
}: {
  organizationId: string;
  limits: Limits;
}) {
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: (form: FormData) => {
      const aiUsd = numberOf(form, "aiUsd");
      return saveUsageLimits({
        data: {
          organizationId,
          limits: {
            aiNanos: aiUsd && Math.round(aiUsd * 100) * 1e7,
            compileSeconds: numberOf(form, "compileSeconds"),
            storageBytes: numberOf(form, "storageBytes"),
          },
        },
      });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["usage"] }),
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    save.mutate(new FormData(event.currentTarget));
  }

  return (
    <SettingsSection title="Organization usage limits">
      <form onSubmit={submit} className="flex flex-col gap-3.5">
        <p className="text-muted-foreground text-sm">
          Leave a limit blank to remove the organization cap.
        </p>
        <div className="flex flex-wrap items-end gap-2">
          <Field className="min-w-48 flex-1">
            <FieldLabel>Monthly AI usage (USD)</FieldLabel>
            <Input
              name="aiUsd"
              type="number"
              min="0"
              max={MAX_AI_USD}
              step="0.01"
              defaultValue={
                limits.aiNanos == null ? "" : (limits.aiNanos / 1e9).toFixed(2)
              }
            />
          </Field>
          <Field className="min-w-48 flex-1">
            <FieldLabel>Monthly compile time (seconds)</FieldLabel>
            <Input
              name="compileSeconds"
              type="number"
              min="0"
              step="1"
              defaultValue={limits.compileSeconds?.toString()}
            />
          </Field>
          <Field className="min-w-48 flex-1">
            <FieldLabel>Storage usage (bytes)</FieldLabel>
            <Input
              name="storageBytes"
              type="number"
              min="0"
              step="1"
              defaultValue={limits.storageBytes?.toString()}
            />
          </Field>
        </div>
        <div className="flex items-start gap-3">
          <Button type="submit" loading={save.isPending}>
            Save limits
          </Button>
          <Message variant="error">
            {save.error &&
              requestErrorMessage(
                save.error,
                "Enter nonnegative whole numbers for compile seconds and storage bytes.",
              )}
          </Message>
          <Message variant="success">
            {save.isSuccess && "Usage settings saved."}
          </Message>
        </div>
      </form>
    </SettingsSection>
  );
}
