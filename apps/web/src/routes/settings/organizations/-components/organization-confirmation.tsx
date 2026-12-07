import { Field, FieldLabel } from "@texfolia/ui/components/field";
import { Input } from "@texfolia/ui/components/input";
import { useState } from "react";

import { ConfirmAlert } from "#/components/confirm-dialog";
import { authClient } from "#/features/auth/auth-client";
import {
  check,
  type OrganizationState,
} from "#/routes/settings/organizations/-hooks/use-organization";

export function OrganizationConfirmation({ org }: { org: OrganizationState }) {
  const { organization, confirmation, error, pending, run, refresh } = org;
  const close = org.closeConfirmation;
  const [typedName, setTypedName] = useState("");
  const closeAll = () => {
    setTypedName("");
    close();
  };

  const config =
    confirmation?.kind === "remove"
      ? {
          title: `Remove ${confirmation.member.name}?`,
          description: `They lose access to ${organization.name}'s projects, and the seat count is updated.`,
          action: "Remove member",
          disabled: false,
          onConfirm: () =>
            void run(async () => {
              check(
                await authClient.organization.removeMember({
                  organizationId: organization.id,
                  memberIdOrEmail: confirmation.member.id,
                }),
                "The member could not be removed. Try again.",
              );
              closeAll();
              await refresh();
              return "Member removed. Billing follows current membership.";
            }),
        }
      : confirmation?.kind === "leave"
        ? {
            title: `Leave ${organization.name}?`,
            description:
              "You lose access to its projects until someone invites you again.",
            action: "Leave organization",
            disabled: false,
            onConfirm: () =>
              void run(async () => {
                check(
                  await authClient.organization.leave({
                    organizationId: organization.id,
                  }),
                  "You could not leave the organization. Try again.",
                );
                await org.left();
              }),
          }
        : confirmation?.kind === "delete"
          ? {
              title: `Delete ${organization.name}?`,
              description:
                "Its projects are deleted for every member. This cannot be undone.",
              action: "Delete organization",
              disabled: typedName !== organization.name,
              onConfirm: () =>
                void run(async () => {
                  check(
                    await authClient.organization.delete({
                      organizationId: organization.id,
                    }),
                    "The organization could not be deleted. Try again.",
                  );
                  await org.left();
                }),
            }
          : null;

  return (
    <ConfirmAlert
      open={!!config}
      onOpenChange={(open) => {
        if (!open) closeAll();
      }}
      title={config?.title}
      description={config?.description}
      error={error}
      pending={pending}
      disabled={config?.disabled}
      action={config?.action}
      pendingAction="Working…"
      onConfirm={() => config?.onConfirm()}
    >
      {confirmation?.kind === "delete" && (
        <Field>
          <FieldLabel htmlFor="delete-organization-name">
            Type {organization.name} to confirm
          </FieldLabel>
          <Input
            id="delete-organization-name"
            autoComplete="off"
            value={typedName}
            onChange={(event) => setTypedName(event.target.value)}
          />
        </Field>
      )}
    </ConfirmAlert>
  );
}
