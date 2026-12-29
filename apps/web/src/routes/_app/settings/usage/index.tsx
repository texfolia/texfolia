import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import type { FormEvent } from "react";
import * as v from "valibot";

import {
  MAX_AI_USD,
  saveUsageLimits,
  usageQuery,
} from "#lib/billing/usage.functions.ts";
import { LocalDate } from "#lib/components/local-date.tsx";
import {
  SettingsPage,
  SettingsSection,
} from "#lib/components/settings/settings-ui.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { OptionSelect } from "#lib/components/ui/option-select.tsx";
import * as Table from "#lib/components/ui/table.tsx";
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
            size="sm"
            render={<Link to="/settings/usage/runs">AI runs</Link>}
          />
          <Button
            variant="outline"
            size="sm"
            render={<a href={`/api/usage/export${exported}`}>Export CSV</a>}
          />
        </>
      }
    >
      {organizationId && organizations.length > 1 && (
        <Field.Root>
          <Field.Label>Organization</Field.Label>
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
        </Field.Root>
      )}

      {organizationId && usage.canManage && (
        <LimitsForm
          key={organizationId}
          organizationId={organizationId}
          limits={usage.limits}
        />
      )}

      <SettingsSection title="Activity log" flush>
        <Table.Root flush>
          <Table.Header>
            <Table.Row>
              <Table.Head>Date</Table.Head>
              <Table.Head>Kind</Table.Head>
              <Table.Head>Meter</Table.Head>
              <Table.Head className="text-right">Amount</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {entries.length === 0 && (
              <Table.Row>
                <Table.Cell
                  colSpan={4}
                  className="text-muted-foreground p-6 text-center text-[0.8125rem]"
                >
                  No usage recorded yet.
                </Table.Cell>
              </Table.Row>
            )}
            {entries.map((entry) => (
              <Table.Row key={entry.id}>
                <Table.Cell className="text-muted-foreground text-[0.8125rem] tabular-nums">
                  <LocalDate value={entry.createdAt} show="time" />
                </Table.Cell>
                <Table.Cell className="capitalize">{entry.kind}</Table.Cell>
                <Table.Cell className="capitalize">
                  {entry.meter ?? "—"}
                </Table.Cell>
                <Table.Cell className="text-right tabular-nums">
                  ${entry.amountUsd}
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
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
          <Field.Root className="min-w-48 flex-1">
            <Field.Label>Monthly AI usage (USD)</Field.Label>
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
          </Field.Root>
          <Field.Root className="min-w-48 flex-1">
            <Field.Label>Monthly compile time (seconds)</Field.Label>
            <Input
              name="compileSeconds"
              type="number"
              min="0"
              step="1"
              defaultValue={limits.compileSeconds?.toString()}
            />
          </Field.Root>
          <Field.Root className="min-w-48 flex-1">
            <Field.Label>Storage usage (bytes)</Field.Label>
            <Input
              name="storageBytes"
              type="number"
              min="0"
              step="1"
              defaultValue={limits.storageBytes?.toString()}
            />
          </Field.Root>
        </div>
        <div className="flex items-start gap-3">
          <Button type="submit" size="sm" loading={save.isPending}>
            Save limits
          </Button>
          <Alert.Message variant="error">
            {save.error &&
              requestErrorMessage(
                save.error,
                "Enter nonnegative whole numbers for compile seconds and storage bytes.",
              )}
          </Alert.Message>
          <Alert.Message variant="success">
            {save.isSuccess && "Usage settings saved."}
          </Alert.Message>
        </div>
      </form>
    </SettingsSection>
  );
}
