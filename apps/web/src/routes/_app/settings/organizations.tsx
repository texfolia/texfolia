import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { X } from "lucide-react";
import {
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  useState,
} from "react";

import { authClient, authData } from "#lib/auth-client.ts";
import {
  SettingsPage,
  SettingsSection,
} from "#lib/components/settings/settings-ui.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import { Badge } from "#lib/components/ui/badge.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import { ConfirmDialog } from "#lib/components/ui/confirm-dialog.tsx";
import * as Empty from "#lib/components/ui/empty.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import * as Frame from "#lib/components/ui/frame.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { OptionSelect, optionsOf } from "#lib/components/ui/option-select.tsx";
import {
  type OrganizationDetails,
  organizationsQuery,
} from "#lib/settings/organizations.functions.ts";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";

export const Route = createFileRoute("/_app/settings/organizations")({
  loader: ({ context: { queryClient } }) =>
    queryClient.ensureQueryData(organizationsQuery),
  head: () => ({ meta: [{ title: "Organizations | Texfolia" }] }),
  component: OrganizationsPage,
});

const { organization: organizations } = authClient;

const roles = { member: "Member", admin: "Admin", owner: "Owner" };
type Role = keyof typeof roles;
const roleOptions = optionsOf(roles);
const invitedRoles = roleOptions.filter(({ value }) => value !== "owner");

const isRole = (role: string): role is Role => role in roles;

/** Runs one change to an organization, then shows them as they now are. */
function useOrganizationChange() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (change: () => Promise<unknown>) => change(),
    // Which projects the person can open depends on their organizations.
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

type Change = (change: () => Promise<unknown>, onSuccess?: () => void) => void;

function OrganizationsPage() {
  const list = useSuspenseQuery(organizationsQuery).data;
  const change = useOrganizationChange();
  const onChange: Change = (run, onSuccess) =>
    change.mutate(run, { onSuccess });

  return (
    <SettingsPage
      title="Organizations"
      description="Share LaTeX projects, teams, and seats with your lab or group."
      error={change.error?.message}
      actions={
        <Button
          variant="outline"
          size="sm"
          render={<a href="#create-organization">New organization</a>}
        />
      }
    >
      <CreateOrganization />
      <div className="flex flex-col gap-5">
        {list.length === 0 ? (
          <Empty.Root>
            <Empty.Header>
              <Empty.Title>No organizations yet</Empty.Title>
              <Empty.Description>
                Create an organization above to collaborate with shared seats
                and teams.
              </Empty.Description>
            </Empty.Header>
          </Empty.Root>
        ) : (
          list.map((organization) => (
            <Organization
              key={organization.id}
              organization={organization}
              onChange={onChange}
            />
          ))
        )}
      </div>
    </SettingsPage>
  );
}

const slugOf = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

function CreateOrganization() {
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: ({ name, slug }: { name: string; slug: string }) =>
      authData(organizations.create({ name, slug })),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({
        queryKey: organizationsQuery.queryKey,
      });
      await navigate({
        to: "/settings/billing",
        search: { organizationId: created?.id },
      });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name")).trim();
    create.mutate({ name, slug: slugOf(String(form.get("slug")) || name) });
  }

  return (
    <SettingsSection title="Create organization">
      <form
        id="create-organization"
        onSubmit={submit}
        className="flex flex-col gap-3.5"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field.Root>
            <Field.Label>Organization name</Field.Label>
            <Input name="name" placeholder="Applied Math Lab" required />
          </Field.Root>
          <Field.Root>
            <Field.Label>Slug</Field.Label>
            <Input name="slug" placeholder="applied-math-lab" />
          </Field.Root>
        </div>
        <div className="flex items-start gap-3">
          <Button type="submit" size="sm" loading={create.isPending}>
            Create organization
          </Button>
          <Alert.Message variant="error">{create.error?.message}</Alert.Message>
        </div>
      </form>
    </SettingsSection>
  );
}

function Organization({
  organization,
  onChange,
}: {
  organization: OrganizationDetails;
  onChange: Change;
}) {
  const { user } = useSuspenseQuery(viewerQuery).data;
  const [inviting, setInviting] = useState(false);
  const [isLeaving, setIsLeaving] = useState(false);
  const { id: organizationId, members, invitations, teams } = organization;
  const canManage =
    organization.role === "owner" || organization.role === "admin";

  return (
    <Frame.Root>
      <Frame.Header>
        <div className="flex flex-col gap-0.5">
          <Frame.Title>{organization.name}</Frame.Title>
          <Frame.Description>/{organization.slug}</Frame.Description>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{organization.role}</Badge>
          {canManage && (
            <Button
              variant="outline"
              size="xs"
              aria-expanded={inviting}
              onClick={() => setInviting(!inviting)}
            >
              Invite member
            </Button>
          )}
          <Button variant="ghost" size="xs" onClick={() => setIsLeaving(true)}>
            Leave
          </Button>
        </div>
        <ConfirmDialog
          open={isLeaving}
          onOpenChange={setIsLeaving}
          title={`Leave ${organization.name}?`}
          description="You lose access to its projects right away, except those shared with you by name or link. Coming back takes a new invitation."
          action="Leave organization"
          onConfirm={() =>
            onChange(() => authData(organizations.leave({ organizationId })))
          }
        />
      </Frame.Header>
      <Frame.Panel>
        <div className="flex flex-col gap-5">
          {inviting && (
            <InviteForm
              onInvite={(invite) =>
                onChange(
                  () =>
                    authData(
                      organizations.inviteMember({ organizationId, ...invite }),
                    ),
                  () => setInviting(false),
                )
              }
            />
          )}

          <Group title={`Members (${members.length})`}>
            <Rows>
              {members.map((member) => (
                <Member
                  key={member.id}
                  member={member}
                  organization={organization}
                  canManage={canManage && member.userId !== user?.id}
                  onChange={onChange}
                />
              ))}
            </Rows>
          </Group>

          {invitations.length > 0 && (
            <Group title={`Pending invitations (${invitations.length})`}>
              <Rows>
                {invitations.map(({ id, email, role }) => (
                  <Row key={id}>
                    <span className="text-muted-foreground text-xs">
                      {email} ({role ?? "member"})
                    </span>
                    {canManage && (
                      <Button
                        variant="destructive-outline"
                        size="xs"
                        aria-label={`Revoke invitation for ${email}`}
                        onClick={() =>
                          onChange(() =>
                            authData(
                              organizations.cancelInvitation({
                                invitationId: id,
                              }),
                            ),
                          )
                        }
                      >
                        Revoke
                      </Button>
                    )}
                  </Row>
                ))}
              </Rows>
            </Group>
          )}

          <Group title={`Teams (${teams.length})`}>
            {canManage && (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const form = event.currentTarget;
                  const name = String(new FormData(form).get("name")).trim();
                  if (name)
                    onChange(
                      () =>
                        authData(
                          organizations.createTeam({ organizationId, name }),
                        ),
                      () => form.reset(),
                    );
                }}
              >
                <Input
                  size="sm"
                  name="name"
                  aria-label="Team name"
                  placeholder="New team name"
                  required
                  className="min-w-48 flex-1"
                />
                <Button type="submit" variant="outline" size="sm">
                  Create team
                </Button>
              </form>
            )}
            {teams.length > 0 && (
              <Rows>
                {teams.map((team) => (
                  <Team
                    key={team.id}
                    team={team}
                    organization={organization}
                    canManage={canManage}
                    onChange={onChange}
                  />
                ))}
              </Rows>
            )}
          </Group>
        </div>
      </Frame.Panel>
    </Frame.Root>
  );
}

function Member({
  member,
  organization,
  canManage,
  onChange,
}: {
  member: OrganizationDetails["members"][number];
  organization: OrganizationDetails;
  canManage: boolean;
  onChange: Change;
}) {
  const [isRemoving, setIsRemoving] = useState(false);
  const { id: memberId, name, email, role } = member;
  const organizationId = organization.id;
  return (
    <Row>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm font-medium">{name || email}</span>
        <span className="text-muted-foreground text-xs">{email}</span>
      </div>
      {canManage && isRole(role) ? (
        <div className="flex flex-wrap items-center gap-2">
          <OptionSelect
            size="sm"
            aria-label={`Role for ${email}`}
            options={
              organization.role === "owner" || role === "owner"
                ? roleOptions
                : invitedRoles
            }
            value={role}
            onValueChange={(role) =>
              onChange(() =>
                authData(
                  organizations.updateMemberRole({
                    organizationId,
                    memberId,
                    role,
                  }),
                ),
              )
            }
          />
          <Button
            variant="destructive-outline"
            size="xs"
            aria-label={`Remove ${email}`}
            onClick={() => setIsRemoving(true)}
          >
            Remove
          </Button>
          <ConfirmDialog
            open={isRemoving}
            onOpenChange={setIsRemoving}
            title={`Remove ${name || email} from ${organization.name}?`}
            description="They lose access to its projects right away, except those shared with them by name or link. Coming back takes a new invitation."
            action="Remove member"
            onConfirm={() =>
              onChange(() =>
                authData(
                  organizations.removeMember({
                    organizationId,
                    memberIdOrEmail: memberId,
                  }),
                ),
              )
            }
          />
        </div>
      ) : (
        <Badge variant="secondary">{role}</Badge>
      )}
    </Row>
  );
}

function InviteForm({
  onInvite,
}: {
  onInvite: (invite: { email: string; role: Role }) => void;
}) {
  const [role, setRole] = useState<Role>("member");
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        onInvite({ email: String(form.get("email")).trim(), role });
      }}
    >
      <Input
        name="email"
        type="email"
        size="sm"
        placeholder="teammate@university.edu"
        aria-label="Teammate email"
        required
        className="min-w-48 flex-1"
      />
      <OptionSelect
        size="sm"
        aria-label="Invitation role"
        options={invitedRoles}
        value={role}
        onValueChange={setRole}
      />
      <Button type="submit" size="sm">
        Send invite
      </Button>
    </form>
  );
}

function Team({
  team,
  organization,
  canManage,
  onChange,
}: {
  team: OrganizationDetails["teams"][number];
  organization: OrganizationDetails;
  canManage: boolean;
  onChange: Change;
}) {
  const scope = { organizationId: organization.id, teamId: team.id };
  const candidates = organization.members
    .filter(({ userId }) => !team.members.some((one) => one.userId === userId))
    .map(({ userId, email }) => ({ value: userId, label: email }));
  const [isDeleting, setIsDeleting] = useState(false);
  const [chosen, setChosen] = useState("");
  const userId = candidates.some(({ value }) => value === chosen)
    ? chosen
    : (candidates[0]?.value ?? "");

  return (
    <div className="flex flex-col gap-3 px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{team.name}</h3>
        {canManage && (
          <Button
            variant="destructive-outline"
            size="xs"
            onClick={() => setIsDeleting(true)}
          >
            Delete team
          </Button>
        )}
      </div>
      <ConfirmDialog
        open={isDeleting}
        onOpenChange={setIsDeleting}
        title={`Delete the team ${team.name}?`}
        description="Its members lose the project access that the team gives them. They stay in the organization."
        action="Delete team"
        onConfirm={() =>
          onChange(() => authData(organizations.removeTeam(scope)))
        }
      />
      {canManage && candidates.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <OptionSelect
            size="sm"
            aria-label={`Add member to ${team.name}`}
            options={candidates}
            value={userId}
            onValueChange={setChosen}
          />
          <Button
            variant="outline"
            size="xs"
            onClick={() =>
              onChange(() =>
                authData(organizations.addTeamMember({ ...scope, userId })),
              )
            }
          >
            Add to team
          </Button>
        </div>
      )}
      {team.members.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {team.members.map(({ id, userId, email }) => (
            <li
              key={id}
              className="bg-muted inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs"
            >
              <span>{email}</span>
              {canManage && (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${email} from ${team.name}`}
                  onClick={() =>
                    onChange(() =>
                      authData(
                        organizations.removeTeamMember({ ...scope, userId }),
                      ),
                    )
                  }
                >
                  <X aria-hidden="true" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{title}</span>
      {children}
    </div>
  );
}

function Rows(props: ComponentProps<"div">) {
  return (
    <div
      className="border-border divide-border divide-y overflow-hidden rounded-lg border"
      {...props}
    />
  );
}

function Row(props: ComponentProps<"div">) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
      {...props}
    />
  );
}
