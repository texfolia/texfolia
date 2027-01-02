import { Cancel01Icon } from "@hugeicons/core-free-icons";
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import {
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  useState,
} from "react";
import * as v from "valibot";

import { ConfirmDialog } from "#components/confirm-dialog.tsx";
import { LocalDate } from "#components/local-date.tsx";
import { Message } from "#components/message.tsx";
import { OptionSelect, optionsOf } from "#components/option-select.tsx";
import {
  SettingsPage,
  SettingsSection,
} from "#components/settings/settings-ui.tsx";
import { Badge } from "#components/ui/badge.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "#components/ui/card.tsx";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "#components/ui/empty.tsx";
import { Field, FieldLabel } from "#components/ui/field.tsx";
import { Icon } from "#components/ui/icon.tsx";
import { Input } from "#components/ui/input.tsx";
import { authClient, authData } from "#lib/auth-client.ts";
import { quoteSeat } from "#lib/billing/billing.functions.ts";
import { billingIntervals, formatPrice } from "#lib/billing/pricing.ts";
import { requestErrorMessage } from "#lib/request-error.ts";
import {
  type OrganizationDetails,
  organizationsQuery,
} from "#lib/settings/organizations.functions.ts";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";

export const Route = createFileRoute("/settings/organizations")({
  // Chosen on the pricing page, for the plan that a new organization buys.
  validateSearch: v.object({
    interval: v.optional(v.fallback(v.picklist(billingIntervals), "year")),
  }),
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
          render={<a href="#create-organization">New organization</a>}
        />
      }
    >
      <CreateOrganization />
      <div className="flex flex-col gap-5">
        {list.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>
                <h3>No organizations yet</h3>
              </EmptyTitle>
              <EmptyDescription>
                Create an organization above to collaborate with shared seats
                and teams.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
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
  const { interval } = Route.useSearch();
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
        search: { organizationId: created?.id, interval },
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
          <Field>
            <FieldLabel>Organization name</FieldLabel>
            <Input name="name" placeholder="Applied Math Lab" required />
          </Field>
          <Field>
            <FieldLabel>Slug</FieldLabel>
            <Input name="slug" placeholder="applied-math-lab" />
          </Field>
        </div>
        <div className="flex items-start gap-3">
          <Button type="submit" loading={create.isPending}>
            Create organization
          </Button>
          <Message variant="error">{create.error?.message}</Message>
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
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{organization.name}</h2>
        </CardTitle>
        <CardDescription>/{organization.slug}</CardDescription>
        <CardAction className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">{organization.role}</Badge>
          {canManage && (
            <Button
              variant="outline"
              size="sm"
              aria-expanded={inviting}
              onClick={() => setInviting(!inviting)}
            >
              Invite member
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => setIsLeaving(true)}>
            Leave
          </Button>
        </CardAction>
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
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-5">
          {inviting && (
            <InviteForm
              organizationId={organizationId}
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
                        size="sm"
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
                  name="name"
                  aria-label="Team name"
                  placeholder="New team name"
                  required
                  className="min-w-48 flex-1"
                />
                <Button type="submit" variant="outline">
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
      </CardContent>
    </Card>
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
            size="sm"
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

type Invite = { email: string; role: Role };

function InviteForm({
  organizationId,
  onInvite,
}: {
  organizationId: string;
  onInvite: (invite: Invite) => void;
}) {
  const [role, setRole] = useState<Role>("member");
  const [isAsking, setIsAsking] = useState(false);
  // What a member costs is shown first, where the plan charges for members.
  const quote = useMutation({
    mutationFn: async (invite: Invite) => ({
      invite,
      seat: await quoteSeat({ data: organizationId }),
    }),
    onSuccess: ({ invite, seat }) =>
      seat ? setIsAsking(true) : onInvite(invite),
  });
  const { invite, seat } = quote.data ?? {};
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        quote.mutate({ email: String(form.get("email")).trim(), role });
      }}
    >
      <Input
        name="email"
        type="email"
        placeholder="teammate@university.edu"
        aria-label="Teammate email"
        required
        className="min-w-48 flex-1"
      />
      <OptionSelect
        aria-label="Invitation role"
        options={invitedRoles}
        value={role}
        onValueChange={setRole}
      />
      <Button type="submit" loading={quote.isPending}>
        Send invite
      </Button>
      <Message variant="error" className="basis-full">
        {quote.error &&
          requestErrorMessage(
            quote.error,
            "Could not work out what this seat costs. Try again.",
          )}
      </Message>
      {invite && seat && (
        <ConfirmDialog
          open={isAsking}
          onOpenChange={setIsAsking}
          title={`Invite ${invite.email}?`}
          description={<SeatCost seat={seat} />}
          action="Send invite"
          variant="default"
          onConfirm={() => onInvite(invite)}
        />
      )}
    </form>
  );
}

function SeatCost({
  seat: { dueCents, periodEnd, isEnding },
}: {
  seat: NonNullable<Awaited<ReturnType<typeof quoteSeat>>>;
}) {
  const end = <LocalDate value={periodEnd} />;
  return dueCents > 0 ? (
    <>
      They need a new seat. Your card is charged when they accept:{" "}
      {formatPrice(dueCents / 100)} if that is today, for the time until {end}.
      {isEnding
        ? "Your plan ends then."
        : "The seat then renews with your plan."}
    </>
  ) : (
    <>
      They take a seat that is already paid for until {end}.{" "}
      {isEnding ? "Your plan ends then." : "It then renews with your plan."}
    </>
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
            size="sm"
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
            aria-label={`Add member to ${team.name}`}
            options={candidates}
            value={userId}
            onValueChange={setChosen}
          />
          <Button
            variant="outline"
            size="sm"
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
                  size="icon-sm"
                  aria-label={`Remove ${email} from ${team.name}`}
                  onClick={() =>
                    onChange(() =>
                      authData(
                        organizations.removeTeamMember({ ...scope, userId }),
                      ),
                    )
                  }
                >
                  <Icon icon={Cancel01Icon} />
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
