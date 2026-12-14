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
import { isOrgAdmin } from "#/lib/auth/organization-roles";

export function OrganizationTeams(props: {
  org: Organization;
  actions: OrganizationActions;
}) {
  const organizationId = props.org.id;
  const manager = () => isOrgAdmin(props.org.role);

  return (
    <section class="border-border grid gap-3 border-t pt-4">
      <h2 class="text-lg font-semibold">Teams</h2>
      <For each={props.org.teams} fallback={<p>No teams yet.</p>}>
        {(team) => {
          const members = () =>
            props.org.members.filter((member) =>
              team.userIds.includes(member.userId),
            );
          const otherMembers = () =>
            props.org.members
              .filter((member) => !team.userIds.includes(member.userId))
              .map((member) => ({
                value: member.userId,
                label: member.name || member.email,
              }));
          return (
            <article class="border-border grid gap-2 rounded border p-3">
              <div class="flex items-center justify-between gap-2">
                <h3 class="font-medium">{team.name}</h3>
                <Show when={manager()}>
                  <Button
                    variant="outline"
                    class="secondary"
                    disabled={props.actions.pending}
                    aria-label={`Delete team ${team.name}`}
                    onClick={() =>
                      props.actions.confirm({
                        title: `Delete ${team.name}?`,
                        description:
                          "Members lose project access granted through this team.",
                        label: "Delete team",
                        async action() {
                          handleOrgResult(
                            await authClient.organization.removeTeam({
                              organizationId,
                              teamId: team.id,
                            }),
                          );
                        },
                      })
                    }
                  >
                    Delete team
                  </Button>
                </Show>
              </div>
              <ul>
                <For each={members()} fallback={<li>No team members yet.</li>}>
                  {(member) => (
                    <li class="flex items-center justify-between gap-2 py-1">
                      <span>{member.name || member.email}</span>
                      <Show when={manager()}>
                        <Button
                          variant="outline"
                          class="secondary"
                          disabled={props.actions.pending}
                          aria-label={`Remove ${member.name} from ${team.name}`}
                          onClick={() =>
                            props.actions.run(async () => {
                              handleOrgResult(
                                await authClient.organization.removeTeamMember({
                                  organizationId,
                                  teamId: team.id,
                                  userId: member.userId,
                                }),
                              );
                            })
                          }
                        >
                          Remove
                        </Button>
                      </Show>
                    </li>
                  )}
                </For>
              </ul>
              <Show when={manager() && otherMembers().length > 0}>
                <form
                  class="flex flex-wrap items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = event.currentTarget;
                    const userId = new FormData(form).get("member");
                    if (typeof userId !== "string" || !userId) return;
                    void props.actions.run(async () => {
                      handleOrgResult(
                        await authClient.organization.addTeamMember({
                          organizationId,
                          teamId: team.id,
                          userId,
                        }),
                      );
                      form.reset();
                    });
                  }}
                >
                  <SelectField
                    name="member"
                    label={`Add a member to ${team.name}`}
                    choices={otherMembers()}
                  />
                  <Button
                    variant="outline"
                    class="secondary"
                    type="submit"
                    disabled={props.actions.pending}
                  >
                    Add member
                  </Button>
                </form>
              </Show>
            </article>
          );
        }}
      </For>
      <Show when={manager()}>
        <form
          class="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const name = String(new FormData(form).get("name") ?? "").trim();
            if (!name) return;
            void props.actions.run(async () => {
              handleOrgResult(
                await authClient.organization.createTeam({
                  organizationId,
                  name,
                }),
              );
              form.reset();
            });
          }}
        >
          <Field class="grid gap-1">
            <FieldLabel>Team name</FieldLabel>
            <Input class="input" name="name" required />
          </Field>
          <Button
            variant="outline"
            class="primary"
            type="submit"
            disabled={props.actions.pending}
          >
            Create team
          </Button>
        </form>
      </Show>
    </section>
  );
}
