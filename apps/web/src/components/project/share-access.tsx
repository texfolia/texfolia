import { revalidate } from "@solidjs/router";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@ui-sdk/solid/alert-dialog";
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from "@ui-sdk/solid/collapsible";
import { createMemo, createSignal, For, Show } from "solid-js";

import {
  changeAccess,
  loadProjectAccess,
  type AccessAction,
} from "~/data/projects/sharing";
import { projectRoleLabels, type ProjectRole } from "~/lib/projects/roles";

import {
  ShareSelect,
  InviteField,
  Identity,
  roles,
  roleOrNone,
  isRole,
} from "./share-fields";

import styles from "./share-dialog.module.css";
import buttonStyles from "~/components/ui/button.module.css";

type Person = { id: string; name: string; email: string | null };
export type ShareProps = {
  projectId: string;
  onStatus: (message: string) => void;
};

function AccessRow(props: {
  id?: string;
  name: string;
  detail?: string | null;
  label: string;
  role: ProjectRole | null;
  canManage: boolean;
  pending: boolean;
  onChange: (role: ProjectRole | null) => void;
  removeConfirm?: string;
}) {
  return (
    <li class={styles.person}>
      <Identity id={props.id} name={props.name} detail={props.detail} />
      <Show
        when={props.canManage}
        fallback={
          <span class={styles.roleText}>
            {props.role ? projectRoleLabels[props.role] : "No access"}
          </span>
        }
      >
        <ShareSelect
          label={props.label}
          value={props.role ?? "none"}
          choices={props.removeConfirm ? roles : roleOrNone}
          disabled={props.pending}
          removeConfirm={props.removeConfirm}
          onChange={(value) => {
            if (isRole(value)) props.onChange(value);
            else if (value === (props.removeConfirm ? "remove" : "none"))
              props.onChange(null);
          }}
        />
      </Show>
    </li>
  );
}

function TransferOwnership(props: {
  organization: string;
  members: Person[];
  pending: boolean;
  onTransfer: (id: string) => void;
}) {
  const [user, setUser] = createSignal<string | null>(null);
  const choices = createMemo(() =>
    props.members.map(({ id, name, email }) => ({
      value: id,
      label: name || email || id,
    })),
  );
  const owner = () => choices().find((item) => item.value === user());
  return (
    <Collapsible class="mt-2 grid gap-2">
      <CollapsibleTrigger class={styles.transferTrigger}>
        Transfer ownership
      </CollapsibleTrigger>
      <CollapsiblePanel class="grid gap-2">
        <p class={styles.hint}>
          Moves the project to a member’s personal projects. Organization access
          ends.
        </p>
        <div class={styles.inviteActions}>
          <ShareSelect
            label="New owner"
            choices={choices()}
            value={user()}
            placeholder="Choose a member"
            onChange={setUser}
          />
          <AlertDialog>
            <AlertDialogTrigger
              data-variant="outline"
              data-size="sm"
              disabled={!owner() || props.pending}
              class={buttonStyles.button}
            >
              Transfer…
            </AlertDialogTrigger>
            <AlertDialogBackdrop />
            <AlertDialogContent class={styles.confirm}>
              <AlertDialogTitle>
                Transfer this project to {owner()?.label}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                It moves to their personal projects, and {props.organization}{" "}
                loses access.
              </AlertDialogDescription>
              <div class={styles.inviteActions}>
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose
                  data-variant="solid"
                  value="confirm"
                  data-agent-confirm={`Makes ${owner()?.label} the owner of this project`}
                  onClick={() => {
                    const id = owner()?.value;
                    if (id) props.onTransfer(id);
                  }}
                >
                  Transfer project
                </AlertDialogClose>
              </div>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

export function AccessSection(props: ShareProps) {
  const { projectId } = props;
  const info = createMemo(() => loadProjectAccess(projectId));
  const [pending, setPending] = createSignal(false);
  async function run(actions: AccessAction[], message: string) {
    if (pending()) return false;
    setPending(true);
    try {
      for (const action of actions) await changeAccess(action);
      if (actions.some((action) => action.kind === "transfer")) {
        window.location.reload();
        return true;
      }
      await revalidate(loadProjectAccess.keyFor(projectId));
      props.onStatus(message);
      return true;
    } catch (cause) {
      props.onStatus(
        cause instanceof Error ? cause.message : "Could not update access.",
      );
      return false;
    } finally {
      setPending(false);
    }
  }

  const suggestions = createMemo(() => {
    const taken = new Set(info().people.map((person) => person.email));
    return (info().organization?.members ?? []).flatMap(
      ({ id, name, email }) =>
        email && !taken.has(email) ? [{ id, name: name || email, email }] : [],
    );
  });
  function changePerson(person: Person, role: ProjectRole | null) {
    const { id: userId, email } = person;
    if (!email) return;
    const name = person.name || email;
    return role
      ? run(
          [{ kind: "grant", projectId, email, role }],
          `${name} ${projectRoleLabels[role].toLowerCase()}.`,
        )
      : run([{ kind: "revoke", projectId, userId }], `Removed ${name}.`);
  }
  return (
    <>
      <Show when={info().canManage}>
        <InviteField
          suggestions={suggestions()}
          pending={pending()}
          onInvite={(emails, role) =>
            run(
              emails.map((email) => ({
                kind: "grant",
                projectId,
                email,
                role,
              })),
              `Shared with ${emails.length === 1 ? emails[0] : `${emails.length} people`}. Anyone without a Texfolia account needs an invite link instead.`,
            )
          }
        />
      </Show>

      <section class={styles.section} aria-labelledby="share-people">
        <h3 id="share-people" class={styles.heading}>
          People with access
        </h3>
        <ul class={styles.people}>
          <Show when={info().owner}>
            {(owner) => (
              <li class={styles.person}>
                <Identity
                  id={owner().id}
                  name={owner().name}
                  detail={owner().email}
                />
                <span class={styles.roleText}>Owner</span>
              </li>
            )}
          </Show>
          <For each={info().people} keyed={(person) => person.id}>
            {(person) => {
              const name = () => person().name || person().email;
              return (
                <AccessRow
                  id={person().id}
                  name={person().name}
                  detail={person().email}
                  label={`Access for ${name()}`}
                  role={person().role}
                  canManage={info().canManage && !!person().email}
                  pending={pending()}
                  removeConfirm={`Removes ${name()}'s access to this project`}
                  onChange={(role) => void changePerson(person(), role)}
                />
              );
            }}
          </For>
        </ul>
        <Show when={!info().people.length && !info().organization}>
          <p class={styles.hint}>Only you can open this project.</p>
        </Show>
      </section>

      <Show when={info().organization}>
        {(organization) => (
          <section class={styles.section} aria-labelledby="share-org">
            <h3 id="share-org" class={styles.heading}>
              {organization().name}
            </h3>
            <ul class={styles.people}>
              <AccessRow
                name="Everyone in the organization"
                detail="Owners and admins can always edit"
                label="Default organization access"
                role={organization().role}
                canManage={info().canManage}
                pending={pending()}
                onChange={(role) =>
                  void run(
                    [{ kind: "organization", projectId, role }],
                    "Organization access updated.",
                  )
                }
              />
              <For each={organization().teams} keyed={(team) => team.id}>
                {(team) => (
                  <AccessRow
                    id={team().id}
                    name={team().name}
                    detail="Team"
                    label={`Access for ${team().name}`}
                    role={team().role}
                    canManage={info().canManage}
                    pending={pending()}
                    onChange={(role) => {
                      const teamId = team().id;
                      void run(
                        [
                          role
                            ? { kind: "grant-team", projectId, teamId, role }
                            : { kind: "revoke-team", projectId, teamId },
                        ],
                        `${team().name} updated.`,
                      );
                    }}
                  />
                )}
              </For>
            </ul>
            <Show when={info().canManage && organization().members.length}>
              <TransferOwnership
                organization={organization().name}
                members={organization().members}
                pending={pending()}
                onTransfer={(userId) =>
                  void run(
                    [{ kind: "transfer", projectId, userId }],
                    "Project transferred.",
                  )
                }
              />
            </Show>
          </section>
        )}
      </Show>
    </>
  );
}
