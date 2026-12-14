import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { For, Show } from "solid-js";

import { SelectField } from "#/components/select-field";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import {
  handleOrgResult,
  type OrganizationActions,
} from "#/features/settings/organization-fields";
import type { Organization } from "#/features/settings/organizations";
import { authClient } from "#/lib/auth/client";
import {
  isOrgAdmin,
  mainOrgRole,
  organizationRoleLabels,
  organizationRoleNames,
} from "#/lib/auth/organization-roles";

export function OrganizationMembers(props: {
  org: Organization;
  userId: string;
  actions: OrganizationActions;
}) {
  const owner = () => mainOrgRole(props.org.role) === "owner";
  const manager = () => isOrgAdmin(props.org.role);
  const owners = () =>
    props.org.members.filter((member) => mainOrgRole(member.role) === "owner")
      .length;
  const roles = organizationRoleNames.map((value) => ({
    value,
    label: organizationRoleLabels[value],
  }));
  const organizationId = props.org.id;

  return (
    <section class="border-border grid gap-3 border-t pt-4">
      <h2 class="text-lg font-semibold">Members</h2>
      <ul class="divide-divider divide-y">
        <For each={props.org.members}>
          {(member) => (
            <li class="grid gap-1 py-3">
              <p>
                {member.name} {member.userId === props.userId ? "(you)" : ""}
              </p>
              <p class="text-sm">{member.email}</p>
              <Show
                when={owner()}
                fallback={
                  <span>
                    {organizationRoleLabels[mainOrgRole(member.role)]}
                  </span>
                }
              >
                <form
                  class="flex flex-wrap items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const value = new FormData(event.currentTarget).get("role");
                    const role = organizationRoleNames.find(
                      (item) => item === value,
                    );
                    if (!role) return;
                    void props.actions.run(async () => {
                      handleOrgResult(
                        await authClient.organization.updateMemberRole({
                          organizationId,
                          memberId: member.id,
                          role,
                        }),
                      );
                    });
                  }}
                >
                  <SelectField
                    name="role"
                    label={`Role of ${member.name}`}
                    choices={roles}
                    initial={mainOrgRole(member.role)}
                    disabled={
                      mainOrgRole(member.role) === "owner" && owners() === 1
                    }
                  />
                  <Button
                    variant="outline"
                    class="secondary"
                    type="submit"
                    disabled={
                      props.actions.pending ||
                      (mainOrgRole(member.role) === "owner" && owners() === 1)
                    }
                  >
                    Save role
                  </Button>
                </form>
              </Show>
              <Show
                when={
                  member.userId !== props.userId &&
                  (owner() ||
                    (manager() && mainOrgRole(member.role) === "member"))
                }
              >
                <Button
                  variant="outline"
                  class="secondary justify-self-start"
                  disabled={props.actions.pending}
                  aria-label={`Remove ${member.name}`}
                  onClick={() =>
                    props.actions.confirm({
                      title: `Remove ${member.name}?`,
                      description:
                        "They lose access to organization projects, and billing follows the updated seat count.",
                      label: "Remove member",
                      async action() {
                        handleOrgResult(
                          await authClient.organization.removeMember({
                            organizationId,
                            memberIdOrEmail: member.id,
                          }),
                        );
                      },
                    })
                  }
                >
                  Remove member
                </Button>
              </Show>
            </li>
          )}
        </For>
      </ul>
      <Show when={manager()}>
        <form
          class="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const data = new FormData(form);
            const email = String(data.get("email") ?? "").trim();
            const role = organizationRoleNames.find(
              (value) => value === data.get("role"),
            );
            if (!email || !role) return;
            void props.actions.run(async () => {
              handleOrgResult(
                await authClient.organization.inviteMember({
                  organizationId,
                  email,
                  role,
                }),
              );
              form.reset();
            });
          }}
        >
          <Field class="grid gap-1">
            <FieldLabel>Invite by email</FieldLabel>
            <Input class="input" type="email" name="email" required />
          </Field>
          <SelectField
            name="role"
            label="Invitation role"
            choices={
              owner() ? roles : roles.filter((role) => role.value === "member")
            }
            initial="member"
          />
          <Button
            variant="outline"
            class="primary"
            type="submit"
            disabled={props.actions.pending}
          >
            Send invitation
          </Button>
        </form>
        <Show when={props.org.invitations.length > 0}>
          <h3 class="font-semibold">Pending invitations</h3>
          <ul class="divide-divider divide-y">
            <For each={props.org.invitations}>
              {(invitation) => (
                <li class="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    {invitation.email} ·{" "}
                    {
                      organizationRoleLabels[
                        mainOrgRole(invitation.role ?? "member")
                      ]
                    }
                  </span>
                  <Button
                    variant="outline"
                    class="secondary"
                    disabled={props.actions.pending}
                    onClick={() =>
                      props.actions.run(async () => {
                        handleOrgResult(
                          await authClient.organization.cancelInvitation({
                            invitationId: invitation.id,
                          }),
                        );
                      })
                    }
                  >
                    Cancel invitation
                  </Button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Show>
    </section>
  );
}
