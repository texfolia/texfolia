import { revalidate } from "@solidjs/router";
import { Button } from "@ui-sdk/solid/button";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { Input } from "@ui-sdk/solid/input";
import { createMemo, createSignal, For, Show } from "solid-js";

import { SelectField } from "#/components/select-field";
import { projectRoleLabels, projectRoles } from "#/lib/projects/roles";
import {
  changeAccess,
  loadProjectAccess,
  type AccessAction,
} from "#/lib/projects/sharing";

const roles = projectRoles.map((value) => ({
  value,
  label: projectRoleLabels[value],
}));
const roleOrNone = [{ value: "none", label: "No access" }, ...roles];
const selectedRole = (data: FormData) =>
  projectRoles.find((item) => item === data.get("role"));

export function ProjectAccess(props: { projectId: string }) {
  const info = createMemo(() => loadProjectAccess(props.projectId));
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");
  const [status, setStatus] = createSignal("");
  const [transfer, setTransfer] = createSignal<{ id: string; name: string }>();

  async function run(
    action: AccessAction,
    message = "Project access updated.",
  ) {
    if (pending()) return;
    setPending(true);
    setError("");
    setStatus("");
    try {
      await changeAccess(action);
      if (action.kind === "transfer") {
        window.location.reload();
        return;
      }
      revalidate(loadProjectAccess.keyFor(props.projectId));
      setStatus(message);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update project access.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <section
      class="border-border mt-4 grid gap-3 border-t pt-4"
      aria-label="Project access"
    >
      <h3 class="font-semibold">People with access</h3>
      <Show when={info().owner}>
        {(owner) => <p>{owner().name} · Owner</p>}
      </Show>
      <ul class="divide-divider divide-y">
        <For
          each={info().people}
          fallback={<li class="text-sm">No direct collaborators.</li>}
        >
          {(person) => (
            <li class="grid gap-2 py-2">
              <span>
                {person.name} · {projectRoleLabels[person.role]}
              </span>
              <Show when={info().canManage && person.email}>
                {(email) => (
                  <form
                    class="flex flex-wrap items-end gap-2"
                    onSubmit={(event) => {
                      event.preventDefault();
                      const role = selectedRole(
                        new FormData(event.currentTarget),
                      );
                      if (role)
                        void run({
                          kind: "grant",
                          projectId: props.projectId,
                          email: email(),
                          role,
                        });
                    }}
                  >
                    <SelectField
                      name="role"
                      label={`Access for ${person.name}`}
                      choices={roles}
                      initial={person.role}
                    />
                    <Button
                      class="secondary"
                      type="submit"
                      disabled={pending()}
                    >
                      Save access
                    </Button>
                    <Button
                      class="secondary"
                      disabled={pending()}
                      aria-label={`Remove access for ${person.name}`}
                      onClick={() =>
                        run({
                          kind: "revoke",
                          projectId: props.projectId,
                          userId: person.id,
                        })
                      }
                    >
                      Remove
                    </Button>
                  </form>
                )}
              </Show>
            </li>
          )}
        </For>
      </ul>
      <Show when={info().canManage}>
        <form
          class="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const fields = new FormData(form);
            const email = String(fields.get("email") ?? "");
            const role = selectedRole(fields);
            if (!role) return;
            void run(
              { kind: "grant", projectId: props.projectId, email, role },
              "Access updated if an eligible account matches that email.",
            );
          }}
        >
          <Field class="grid gap-1">
            <FieldLabel>Collaborator email</FieldLabel>
            <Input class="input" name="email" type="email" required />
          </Field>
          <SelectField
            name="role"
            label="Collaborator role"
            choices={roles}
            initial="viewer"
          />
          <Button class="primary" type="submit" disabled={pending()}>
            Share with collaborator
          </Button>
        </form>
      </Show>
      <Show when={info().organization}>
        {(organization) => (
          <div class="grid gap-3">
            <h3 class="font-semibold">{organization().name}</h3>
            <p class="text-sm">
              Owners and admins can edit. Default member access{" "}
              <Show when={organization().role} fallback="No access">
                {(role) => projectRoleLabels[role()]}
              </Show>
              .
            </p>
            <Show when={info().canManage}>
              <form
                class="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const role =
                    selectedRole(new FormData(event.currentTarget)) ?? null;
                  void run({
                    kind: "organization",
                    projectId: props.projectId,
                    role,
                  });
                }}
              >
                <SelectField
                  name="role"
                  label="Default organization access"
                  choices={roleOrNone}
                  initial={organization().role ?? "none"}
                />
                <Button class="secondary" type="submit" disabled={pending()}>
                  Save organization access
                </Button>
              </form>
            </Show>
            <ul class="divide-divider divide-y" aria-label="Team access">
              <For each={organization().teams}>
                {(team) => (
                  <li class="py-2">
                    <Show
                      when={info().canManage}
                      fallback={
                        <span>
                          {team.name} ·{" "}
                          {team.role && projectRoleLabels[team.role]}
                        </span>
                      }
                    >
                      <form
                        class="flex flex-wrap items-end gap-2"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const role = selectedRole(
                            new FormData(event.currentTarget),
                          );
                          void run(
                            role
                              ? {
                                  kind: "grant-team",
                                  projectId: props.projectId,
                                  teamId: team.id,
                                  role,
                                }
                              : {
                                  kind: "revoke-team",
                                  projectId: props.projectId,
                                  teamId: team.id,
                                },
                          );
                        }}
                      >
                        <SelectField
                          name="role"
                          label={`Access for ${team.name}`}
                          choices={roleOrNone}
                          initial={team.role ?? "none"}
                        />
                        <Button
                          class="secondary"
                          type="submit"
                          disabled={pending()}
                        >
                          Save team access
                        </Button>
                      </form>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
            <Show when={info().canManage && organization().members.length}>
              <form
                class="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const userId = new FormData(event.currentTarget).get(
                    "recipient",
                  );
                  const member = organization().members.find(
                    ({ id }) => id === userId,
                  );
                  if (member) setTransfer(member);
                }}
              >
                <SelectField
                  name="recipient"
                  label="Transfer to a member’s personal projects"
                  choices={organization().members.map((member) => ({
                    value: member.id,
                    label: member.name || member.email || member.id,
                  }))}
                />
                <Button class="secondary" type="submit" disabled={pending()}>
                  Review transfer
                </Button>
              </form>
              <Show when={transfer()}>
                {(person) => (
                  <div class="border-control grid gap-2 rounded border p-3">
                    <p>
                      Transfer this project to {person().name}? Organization
                      access will end.
                    </p>
                    <div class="flex gap-2">
                      <Button
                        class="secondary"
                        disabled={pending()}
                        onClick={() => setTransfer(undefined)}
                      >
                        Cancel
                      </Button>
                      <Button
                        class="primary"
                        disabled={pending()}
                        onClick={() =>
                          run({
                            kind: "transfer",
                            projectId: props.projectId,
                            userId: person().id,
                          })
                        }
                      >
                        Transfer project
                      </Button>
                    </div>
                  </div>
                )}
              </Show>
            </Show>
          </div>
        )}
      </Show>
      <Show when={error()}>
        <p role="alert">{error()}</p>
      </Show>
      <p role="status">{status()}</p>
    </section>
  );
}
