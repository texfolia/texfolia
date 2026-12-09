import { IconRefresh } from "@tabler/icons-react";
import { useLiveQuery } from "@tanstack/react-db";
import { Button } from "@texfolia/ui/components/button";
import { Input } from "@texfolia/ui/components/input";
import {
  NativeSelect,
  NativeSelectOption,
} from "@texfolia/ui/components/native-select";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as v from "valibot";

import { PlanLimitNotice } from "#/lib/billing/plan-limit-notice";
import {
  type ProjectRole,
  projectRoleLabels,
  projectRoles,
} from "#/lib/projects/roles";
import {
  getProjectAccess,
  grantProjectAccess,
  grantTeamAccess,
  revokeProjectAccess,
  revokeTeamAccess,
  setOrganizationRole,
} from "#/lib/sharing/project-sharing.functions";
import { grantProjectAccessSchema } from "#/lib/sharing/project-sharing.schema";
import {
  createProjectAccessStore,
  type ProjectAccessApi,
  type ProjectAccessPerson,
} from "#/lib/sharing/sharing-collections";
import { useWorkspaceActions } from "#/lib/workspace/workspace-provider";

import { ProjectShareLinks } from "./project-share-links";

// Most access first, as in Google Docs.
const roleOptions = [...projectRoles].reverse();

const accessApi: ProjectAccessApi = {
  getProjectAccess: (projectId) => getProjectAccess({ data: { projectId } }),
  grantProjectAccess: (data) => grantProjectAccess({ data }),
  revokeProjectAccess: (data) => revokeProjectAccess({ data }),
  setOrganizationRole: (data) => setOrganizationRole({ data }),
  grantTeamAccess: (data) => grantTeamAccess({ data }),
  revokeTeamAccess: (data) => revokeTeamAccess({ data }),
};

export function ProjectCollaboration() {
  const { projectId } = useWorkspaceActions();
  return <ProjectAccessPanel projectId={projectId} />;
}

function RoleSelect({
  label,
  value,
  disabled,
  none,
  onChange,
}: {
  label: string;
  value: ProjectRole | null;
  disabled: boolean;
  // The label for no access, when it is a choice.
  none?: string;
  onChange: (role: ProjectRole | null) => void;
}) {
  return (
    <NativeSelect
      aria-label={label}
      value={value ?? ""}
      disabled={disabled}
      size="sm"
      onChange={(event) =>
        onChange((event.target.value || null) as ProjectRole | null)
      }
    >
      {none !== undefined && (
        <NativeSelectOption value="">{none}</NativeSelectOption>
      )}
      {roleOptions.map((role) => (
        <NativeSelectOption key={role} value={role}>
          {projectRoleLabels[role]}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

export function ProjectAccessPanel({ projectId }: { projectId: string }) {
  const store = useMemo(
    () => createProjectAccessStore(projectId, accessApi),
    [projectId],
  );
  const { data: metaRows } = useLiveQuery(store.meta);
  const { data: people } = useLiveQuery(store.people);
  const { data: teams } = useLiveQuery(store.teams);
  const meta = metaRows[0];
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const teamForm = useRef<HTMLFormElement>(null);

  useEffect(() => () => void store.cleanup(), [store]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    setError("");
    try {
      await store.refresh();
    } catch {
      setError("Could not load project access. Refresh to try again.");
    } finally {
      setRefreshing(false);
    }
  }, [store]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function run(
    action: () => Promise<string | void>,
    nextNotice?: string,
  ) {
    setError("");
    setNotice("");
    try {
      const resolved = await action();
      setNotice(resolved ?? nextNotice ?? "");
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "Access could not be updated. Try again.",
      );
    }
  }

  function setRole(person: ProjectAccessPerson, role: ProjectRole) {
    if (!person.email) return;
    void run(
      () => store.setPersonRole(person.id, role),
      `Access updated for ${person.name}.`,
    );
  }

  function remove(person: ProjectAccessPerson) {
    void run(
      () => store.removePerson(person.id),
      `Access removed for ${person.name}.`,
    );
  }

  const canManage = !!meta?.canManage;
  const organizationName = meta?.organizationName ?? null;
  const organizationRole = meta?.organizationRole ?? null;
  const grantedTeams = teams.filter((team) => team.role);
  const otherTeams = teams.filter((team) => !team.role);
  return (
    <section aria-label="Project access" className="text-xs">
      <div className="flex h-8 items-center justify-between border-b px-2">
        <h3 className="font-medium">Project access</h3>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Refresh project access"
          disabled={refreshing}
          onClick={() => void refresh()}
        >
          <IconRefresh />
        </Button>
      </div>
      {!meta && !error && (
        <p role="status" className="text-muted-foreground p-2">
          Loading collaborators…
        </p>
      )}
      <ul className="divide-y" aria-label="People and teams with access">
        {meta?.owner && (
          <li className="flex items-center gap-2 px-2 py-1.5">
            <span className="min-w-0 flex-1">
              <span
                className="block truncate"
                title={meta.owner.email ?? undefined}
              >
                {meta.owner.name}
              </span>
              <span className="text-muted-foreground">Owner</span>
            </span>
          </li>
        )}
        {organizationName && (
          <>
            <li className="flex items-center gap-2 px-2 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  Owners and admins of {organizationName}
                </span>
                <span className="text-muted-foreground">
                  Can edit and manage access
                </span>
              </span>
            </li>
            <li className="flex items-center gap-2 px-2 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate">
                  Everyone in {organizationName}
                </span>
                {!canManage && (
                  <span className="text-muted-foreground">
                    {organizationRole
                      ? projectRoleLabels[organizationRole]
                      : "No access unless added"}
                  </span>
                )}
              </span>
              {canManage && (
                <RoleSelect
                  label={`Access for everyone in ${organizationName}`}
                  value={organizationRole}
                  none="No access"
                  disabled={!canManage}
                  onChange={(role) =>
                    void run(
                      () => store.setOrganizationRole(role),
                      "Organization access updated.",
                    )
                  }
                />
              )}
            </li>
            {grantedTeams.map((team) => (
              <li key={team.id} className="flex items-center gap-2 px-2 py-1.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{team.name}</span>
                  <span className="text-muted-foreground">
                    {canManage
                      ? "Team"
                      : `Team · ${team.role && projectRoleLabels[team.role]}`}
                  </span>
                </span>
                {canManage && team.role && (
                  <>
                    <RoleSelect
                      label={`Access for team ${team.name}`}
                      value={team.role}
                      disabled={!canManage}
                      onChange={(role) =>
                        role &&
                        void run(
                          () => store.setTeamRole(team.id, role),
                          `Access updated for ${team.name}.`,
                        )
                      }
                    />
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={`Remove team ${team.name}`}
                      onClick={() =>
                        void run(
                          () => store.setTeamRole(team.id, null),
                          `Access removed for ${team.name}.`,
                        )
                      }
                    >
                      Remove
                    </Button>
                  </>
                )}
              </li>
            ))}
          </>
        )}
        {people.map((person) => (
          <li key={person.id} className="flex items-center gap-2 px-2 py-1.5">
            <span className="min-w-0 flex-1">
              <span
                className="block truncate"
                title={person.email ?? undefined}
              >
                {person.name}
              </span>
              {!canManage && (
                <span className="text-muted-foreground">
                  {projectRoleLabels[person.role]}
                </span>
              )}
            </span>
            {canManage && (
              <>
                <RoleSelect
                  label={`Access for ${person.name}`}
                  value={person.role}
                  disabled={!canManage}
                  onChange={(role) => role && setRole(person, role)}
                />
                <Button
                  variant="ghost"
                  size="xs"
                  aria-label={`Remove ${person.name}`}
                  onClick={() => remove(person)}
                >
                  Remove
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
      {canManage && (
        <form
          ref={form}
          aria-label="Share project"
          className="flex flex-col gap-2 border-t p-2"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const parsed = v.safeParse(grantProjectAccessSchema, {
              projectId,
              email: fields.get("email"),
              role: fields.get("role"),
            });
            if (!parsed.success) {
              setError("Enter a valid email and choose an access level.");
              return;
            }
            form.current?.reset();
            void run(
              () => store.grantPerson(parsed.output.email, parsed.output.role),
              organizationName
                ? "If that email belongs to a member, they now have access."
                : "If that email has a Texfolia account, it now has access.",
            );
          }}
        >
          <label className="block flex flex-col gap-1">
            <span>
              {organizationName
                ? `Share with a member of ${organizationName}`
                : "Share with an existing account"}
            </span>
            <Input
              name="email"
              type="email"
              required
              placeholder="colleague@example.com"
              autoComplete="email"
            />
          </label>
          <div className="flex gap-1">
            <NativeSelect
              name="role"
              aria-label="Project access level"
              defaultValue="viewer"
              className="min-w-0 flex-1"
            >
              {roleOptions.map((role) => (
                <NativeSelectOption key={role} value={role}>
                  {projectRoleLabels[role]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <Button type="submit" size="sm">
              Share
            </Button>
          </div>
          <p className="text-muted-foreground">
            Commenters can add and resolve comments but not edit files. Use the
            same email again to change a person’s role.
          </p>
        </form>
      )}
      {canManage && otherTeams.length > 0 && (
        <form
          ref={teamForm}
          aria-label="Share with a team"
          className="flex flex-col gap-2 border-t p-2"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const teamId = String(fields.get("team") ?? "");
            const role = fields.get("role") as ProjectRole;
            const team = otherTeams.find((item) => item.id === teamId);
            if (!team) return;
            teamForm.current?.reset();
            void run(
              () => store.setTeamRole(teamId, role),
              `${team.name} now has access.`,
            );
          }}
        >
          <span className="block">Share with a team</span>
          <div className="flex gap-1">
            <NativeSelect
              name="team"
              aria-label="Team"
              className="min-w-0 flex-1"
            >
              {otherTeams.map((team) => (
                <NativeSelectOption key={team.id} value={team.id}>
                  {team.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <NativeSelect
              name="role"
              aria-label="Team access level"
              defaultValue="viewer"
            >
              {roleOptions.map((role) => (
                <NativeSelectOption key={role} value={role}>
                  {projectRoleLabels[role]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <Button type="submit" size="sm">
              Add
            </Button>
          </div>
        </form>
      )}
      {canManage && <ProjectShareLinks projectId={projectId} />}
      {meta && !organizationName && people.length === 0 && meta.owner && (
        <p className="text-muted-foreground px-2 py-1.5">
          Only the owner has access.
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive p-2 wrap-anywhere">
          <PlanLimitNotice message={error} />
        </p>
      )}
      <p role="status" className="text-muted-foreground px-2 empty:hidden">
        {notice}
      </p>
    </section>
  );
}
