import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { For, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { SelectField } from "~/components/ui/select-field";
import type { Organization } from "~/data/settings/organizations";
import { authClient } from "~/lib/auth/client";
import {
  isOrgAdmin,
  mainOrgRole,
  organizationRoleLabels,
  organizationRoleNames,
} from "~/lib/auth/organization-roles";
import {
  handleOrgResult,
  type OrganizationActions,
} from "~/lib/settings/organization-fields";

import styles from "~/styles/settings.module.css";

export function OrganizationMembers(props: {
  org: Organization;
  userId: string;
  actions: OrganizationActions;
}) {
  const owner = () => mainOrgRole(props.org.role) === "owner";
  const manager = () => isOrgAdmin(props.org.role);
  const canManage = (role: string) =>
    owner() || (manager() && mainOrgRole(role) !== "owner");
  const owners = () =>
    props.org.members.filter((member) => mainOrgRole(member.role) === "owner")
      .length;
  const roles = organizationRoleNames.map((value) => ({
    value,
    label: organizationRoleLabels[value],
  }));
  const choices = () =>
    owner() ? roles : roles.filter(({ value }) => value !== "owner");
  const organizationId = props.org.id;

  return (
    <section class={styles.panel}>
      <h2>Members</h2>
      <ul class="divide-divider divide-y">
        <For each={props.org.members}>
          {(member) => (
            <li class="grid gap-1 py-3">
              <p>
                {member.name} {member.userId === props.userId ? "(you)" : ""}
              </p>
              <p class="text-sm">{member.email}</p>
              <Show
                when={canManage(member.role)}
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
                    choices={choices()}
                    initial={mainOrgRole(member.role)}
                    disabled={
                      mainOrgRole(member.role) === "owner" && owners() === 1
                    }
                  />
                  <Button
                    variant="outline"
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
                when={member.userId !== props.userId && canManage(member.role)}
              >
                <Button
                  variant="outline"
                  class="justify-self-start"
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
            <Input type="email" name="email" required />
          </Field>
          <SelectField
            name="role"
            label="Invitation role"
            choices={choices()}
            initial="member"
          />
          <Button type="submit" disabled={props.actions.pending}>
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
