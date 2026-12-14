import { Share } from "@lucide/solid";
import { revalidate } from "@solidjs/router";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { createMemo, createSignal, For, Loading, Show } from "solid-js";

import { SelectField } from "#/components/select-field";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { projectRoleLabels, projectRoles } from "#/features/projects/roles";
import {
  addShareLink,
  changeAccess,
  loadLinks,
  loadProjectAccess,
  removeShareLink,
  type AccessAction,
} from "#/features/projects/sharing";

const linkTypes = [
  { role: "viewer", label: "Create view link" },
  { role: "commenter", label: "Create comment link" },
  { role: "editor", label: "Create edit link" },
] as const;

const roles = projectRoles.map((value) => ({
  value,
  label: projectRoleLabels[value],
}));
const roleOrNone = [{ value: "none", label: "No access" }, ...roles];
const selectedRole = (data: FormData) =>
  projectRoles.find((item) => item === data.get("role"));

function ProjectAccessSection(props: { projectId: string }) {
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
      class="border-border grid gap-3 border-t pt-4"
      aria-label="Project access"
    >
      <h3>People with access</h3>
      <Show when={info().owner}>
        {(owner) => <p>{owner().name} · Owner</p>}
      </Show>
      <ul class="divide-divider divide-y">
        <For each={info().people} fallback={<li>No direct collaborators.</li>}>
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
                      variant="outline"
                      type="submit"
                      disabled={pending()}
                    >
                      Save access
                    </Button>
                    <Button
                      variant="outline"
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
          <Field>
            <FieldLabel>Collaborator email</FieldLabel>
            <Input name="email" type="email" required />
          </Field>
          <SelectField
            name="role"
            label="Collaborator role"
            choices={roles}
            initial="viewer"
          />
          <Button type="submit" disabled={pending()}>
            Share with collaborator
          </Button>
        </form>
      </Show>
      <Show when={info().organization}>
        {(organization) => (
          <div class="grid gap-3">
            <h3>{organization().name}</h3>
            <p>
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
                <Button variant="outline" type="submit" disabled={pending()}>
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
                          variant="outline"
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
                <Button variant="outline" type="submit" disabled={pending()}>
                  Review transfer
                </Button>
              </form>
              <Show when={transfer()}>
                {(person) => (
                  <div class="border-border grid gap-2 border p-3">
                    <p>
                      Transfer this project to {person().name}? Organization
                      access will end.
                    </p>
                    <div class="flex gap-2">
                      <Button
                        variant="outline"
                        disabled={pending()}
                        onClick={() => setTransfer(undefined)}
                      >
                        Cancel
                      </Button>
                      <Button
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

export function ShareDialog(props: { projectId: string }) {
  const [open, setOpen] = createSignal(false);
  const [link, setLink] = createSignal<{ id: string; url: string }>();
  const [status, setStatus] = createSignal("");
  const [pending, setPending] = createSignal(false);
  let recipient: HTMLInputElement | undefined;
  const data = createMemo(() =>
    open() ? loadLinks(props.projectId) : undefined,
  );

  async function run(operation: () => Promise<void>) {
    if (pending()) return;
    setPending(true);
    setStatus("");
    try {
      await operation();
    } catch {
      setStatus("Could not update share links. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open()} onOpenChange={(value) => setOpen(value)}>
      <DialogTrigger aria-label="Share" title="Share">
        <Share aria-hidden="true" />
        <span class="hidden sm:inline">Share</span>
      </DialogTrigger>
      <DialogBackdrop />
      <DialogContent>
        <DialogTitle>Share this project</DialogTitle>
        <DialogDescription>
          View links work without an account. Comment and edit links require
          sign-in.
        </DialogDescription>
        <Loading fallback={<p>Loading share links…</p>}>
          <Show
            when={data()?.canManage}
            fallback={<p>Ask a project manager to create or revoke links.</p>}
          >
            <div class="flex flex-wrap gap-2">
              <For each={linkTypes}>
                {(type) => (
                  <Button
                    variant="outline"
                    disabled={pending()}
                    onClick={() =>
                      run(async () => {
                        const created = await addShareLink({
                          projectId: props.projectId,
                          role: type.role,
                          ...(recipient?.value.trim()
                            ? { recipientEmail: recipient.value.trim() }
                            : {}),
                        });
                        setLink({
                          id: created.id,
                          url: new URL(created.path, window.location.origin)
                            .href,
                        });
                        await revalidate("project-share-links");
                      })
                    }
                  >
                    {type.label}
                  </Button>
                )}
              </For>
            </div>
            <Field>
              <FieldLabel>Email a copy of the new link (optional)</FieldLabel>
              <Input
                type="email"
                ref={(element) => {
                  recipient = element;
                }}
              />
            </Field>
            <Show when={link()}>
              {(created) => (
                <div class="grid gap-2">
                  <output aria-label="New share link" class="break-all">
                    {created().url}
                  </output>
                  <Button
                    variant="outline"
                    class="justify-self-start"
                    onClick={async () => {
                      await navigator.clipboard.writeText(created().url);
                      setStatus("Link copied.");
                    }}
                  >
                    Copy link
                  </Button>
                </div>
              )}
            </Show>
            <ul class="divide-divider divide-y">
              <For each={data()?.links}>
                {(previous) => (
                  <li class="flex items-center justify-between gap-4 py-2">
                    <span>{previous.role}</span>
                    <Button
                      variant="outline"
                      disabled={pending()}
                      onClick={() =>
                        run(async () => {
                          await removeShareLink(props.projectId, previous.id);
                          if (link()?.id === previous.id) setLink(undefined);
                          await revalidate("project-share-links");
                        })
                      }
                    >
                      Revoke
                    </Button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Loading>
        <Show when={open()}>
          <Loading fallback={<p>Loading project access…</p>}>
            <ProjectAccessSection projectId={props.projectId} />
          </Loading>
        </Show>
        <p role="status">{status()}</p>
        <DialogClose>Close</DialogClose>
      </DialogContent>
    </Dialog>
  );
}
