import { Building2, Check, Link2, Mail, Share, X } from "@lucide/solid";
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
import {
  Combobox,
  ComboboxChip,
  ComboboxChipRemove,
  ComboboxChips,
  ComboboxContent,
  ComboboxCreate,
  ComboboxInput,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxValue,
} from "@ui-sdk/solid/combobox";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import {
  createMemo,
  createSignal,
  For,
  Loading,
  onSettled,
  Show,
} from "solid-js";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { PersonAvatar } from "~/components/ui/person-avatar";
import {
  addShareLink,
  changeAccess,
  loadLinks,
  loadProjectAccess,
  removeShareLink,
  type AccessAction,
} from "~/data/projects/sharing";
import {
  projectRoleLabels,
  projectRoleLinkTitles,
  projectRoles,
  projectRoleVerbs,
  type ProjectRole,
} from "~/lib/projects/roles";

import styles from "~/styles/share.module.css";

type Choice = { value: string; label: string };

const roles: Choice[] = projectRoles.map((value) => ({
  value,
  label: projectRoleLabels[value],
}));
const roleOrNone: Choice[] = [{ value: "none", label: "No access" }, ...roles];
const isRole = (value: string): value is ProjectRole =>
  (projectRoles as readonly string[]).includes(value);

const emailPattern = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const separators = /[\s,;]+/;

function RoleSelect(props: {
  label: string;
  value: string;
  choices: Choice[];
  disabled?: boolean;
  removeConfirm?: string;
  onChange: (value: string) => void;
}) {
  return (
    <Select
      value={props.value}
      items={props.choices}
      disabled={props.disabled}
      onValueChange={(value) => {
        if (value && value !== props.value) props.onChange(value);
      }}
    >
      <SelectTrigger aria-label={props.label} class={styles.roleTrigger}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent class={styles.roleMenu}>
        <For each={props.choices}>
          {(choice) => (
            <SelectItem value={choice.value}>
              <SelectItemText>{choice.label}</SelectItemText>
              <SelectItemIndicator />
            </SelectItem>
          )}
        </For>
        <Show when={props.removeConfirm}>
          {(confirm) => (
            <>
              <SelectSeparator />
              <SelectItem
                value="remove"
                data-destructive
                data-agent-confirm={confirm()}
              >
                <SelectItemText>Remove access</SelectItemText>
              </SelectItem>
            </>
          )}
        </Show>
      </SelectContent>
    </Select>
  );
}

function PersonRow(props: {
  id: string;
  name: string;
  email?: string | null;
  children: unknown;
}) {
  return (
    <li class={styles.person}>
      <PersonAvatar id={props.id} name={props.name || props.email || "?"} />
      <span class={styles.personText}>
        <span class={styles.personName}>
          {props.name || props.email || "Unnamed"}
        </span>
        <Show when={props.name && props.email}>
          <span class={styles.personEmail}>{props.email}</span>
        </Show>
      </span>
      {props.children as never}
    </li>
  );
}

function InviteField(props: {
  suggestions: { id: string; name: string; email: string }[];
  pending: boolean;
  onInvite: (emails: string[], role: ProjectRole) => Promise<boolean>;
}) {
  const [invitees, setInvitees] = createSignal<string[]>([]);
  const [query, setQuery] = createSignal("");
  const [role, setRole] = createSignal<ProjectRole>("editor");
  let input: HTMLInputElement | undefined;

  const labelOf = (email: string) =>
    props.suggestions.find((person) => person.email === email)?.name || email;
  const add = (emails: string[]) =>
    setInvitees((current) => [
      ...current,
      ...emails.filter((email) => !current.includes(email)),
    ]);

  async function submit() {
    if (!invitees().length || props.pending) return;
    if (await props.onInvite(invitees(), role())) {
      setInvitees([]);
      input?.focus();
    }
  }

  onSettled(() => {
    input?.focus();
  });

  return (
    <form
      class={styles.invite}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Combobox
        multiple
        autoHighlight
        value={invitees()}
        query={query()}
        itemToLabel={labelOf}
        onValueChange={(value) => setInvitees(value ?? [])}
        onQueryChange={(next) => {
          const parts = next.split(separators);
          const complete = parts.slice(0, -1).map((part) => part.toLowerCase());
          const emails = complete.filter((part) => emailPattern.test(part));
          if (emails.length) {
            add(emails);
            setQuery(
              [
                ...complete.filter((part) => !emailPattern.test(part) && part),
                parts.at(-1),
              ]
                .filter(Boolean)
                .join(" "),
            );
            return;
          }
          setQuery(next);
        }}
      >
        <ComboboxLabel class="sr-only">Add people</ComboboxLabel>
        <ComboboxChips class={styles.chips}>
          <ComboboxValue>
            {(state) => (
              <For each={state.value as string[]}>
                {(email) => (
                  <ComboboxChip value={email} class={styles.chip}>
                    <PersonAvatar
                      id={email}
                      name={labelOf(email)}
                      class="size-4.5 text-[8px]"
                    />
                    {labelOf(email)}
                    <ComboboxChipRemove
                      aria-label={`Remove ${labelOf(email)}`}
                      class={styles.chipRemove}
                    >
                      <X aria-hidden="true" />
                    </ComboboxChipRemove>
                  </ComboboxChip>
                )}
              </For>
            )}
          </ComboboxValue>
          <ComboboxInput
            ref={(element) => {
              input = element;
            }}
            class={styles.chipsInput}
            placeholder={
              invitees().length ? "Add more people" : "Add people by email"
            }
            onKeyDown={(event) => {
              if (event.key !== "Enter" || query() || !invitees().length)
                return;
              event.preventDefault();
              void submit();
            }}
          />
        </ComboboxChips>
        <ComboboxContent class={styles.suggestions}>
          <ComboboxList>
            <For each={props.suggestions} keyed={(person) => person.email}>
              {(person) => (
                <ComboboxItem
                  value={person().email}
                  label={`${person().name} ${person().email}`}
                  class={styles.suggestion}
                >
                  <PersonAvatar id={person().id} name={person().name} />
                  <span class={styles.personText}>
                    <span class={styles.personName}>{person().name}</span>
                    <span class={styles.personEmail}>{person().email}</span>
                  </span>
                </ComboboxItem>
              )}
            </For>
            <ComboboxCreate
              minLength={3}
              class={styles.suggestion}
              onCreate={async (text) => {
                const email = text.trim().toLowerCase();
                if (!emailPattern.test(email))
                  throw new Error("Enter a full email, like ada@example.com.");
                add([email]);
                setQuery("");
              }}
            >
              {(state) => (
                <>
                  <span class={styles.createIcon} aria-hidden="true">
                    <Mail />
                  </span>
                  <span class={styles.personText}>
                    <span class={styles.personName}>Invite {state.query}</span>
                    <Show
                      when={state.error}
                      fallback={
                        <span class={styles.personEmail}>
                          {emailPattern.test(state.query.trim())
                            ? "Press Enter to add"
                            : "Keep typing a full email address"}
                        </span>
                      }
                    >
                      {(error) => (
                        <span class={styles.createError}>
                          {(error() as Error).message}
                        </span>
                      )}
                    </Show>
                  </span>
                </>
              )}
            </ComboboxCreate>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <Show when={invitees().length > 0}>
        <div class={styles.inviteActions}>
          <RoleSelect
            label="Role for new people"
            value={role()}
            choices={roles}
            onChange={(value) => {
              if (isRole(value)) setRole(value);
            }}
          />
          <Button type="submit" size="sm" disabled={props.pending}>
            Invite
          </Button>
        </div>
      </Show>
    </form>
  );
}

function AccessSection(props: {
  projectId: string;
  onStatus: (message: string) => void;
}) {
  const info = createMemo(() => loadProjectAccess(props.projectId));
  const [pending, setPending] = createSignal(false);
  const [transferTo, setTransferTo] = createSignal<string>();

  async function run(actions: AccessAction[], message: string) {
    if (pending()) return false;
    setPending(true);
    try {
      for (const action of actions) await changeAccess(action);
      if (actions.some((action) => action.kind === "transfer")) {
        window.location.reload();
        return true;
      }
      await revalidate(loadProjectAccess.keyFor(props.projectId));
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

  const suggestions = () => {
    const taken = new Set(info().people.map((person) => person.email));
    return (info().organization?.members ?? [])
      .filter(
        (member): member is typeof member & { email: string } =>
          Boolean(member.email) && !taken.has(member.email),
      )
      .map((member) => ({
        id: member.id,
        name: member.name || member.email,
        email: member.email,
      }));
  };

  const transferName = () => {
    const member = info().organization?.members.find(
      (person) => person.id === transferTo(),
    );
    return member?.name || member?.email || "";
  };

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
                projectId: props.projectId,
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
              <PersonRow
                id={owner().id}
                name={owner().name}
                email={owner().email}
              >
                <span class={styles.roleText}>Owner</span>
              </PersonRow>
            )}
          </Show>
          <For each={info().people} keyed={(person) => person.id}>
            {(person) => (
              <PersonRow
                id={person().id}
                name={person().name}
                email={person().email}
              >
                <Show
                  when={info().canManage && person().email}
                  fallback={
                    <span class={styles.roleText}>
                      {projectRoleLabels[person().role]}
                    </span>
                  }
                >
                  {(email) => (
                    <RoleSelect
                      label={`Access for ${person().name || email()}`}
                      value={person().role}
                      choices={roles}
                      disabled={pending()}
                      removeConfirm={`Removes ${person().name || email()}'s access to this project`}
                      onChange={(value) =>
                        void (value === "remove"
                          ? run(
                              [
                                {
                                  kind: "revoke",
                                  projectId: props.projectId,
                                  userId: person().id,
                                },
                              ],
                              `Removed ${person().name || email()}.`,
                            )
                          : isRole(value) &&
                            run(
                              [
                                {
                                  kind: "grant",
                                  projectId: props.projectId,
                                  email: email(),
                                  role: value,
                                },
                              ],
                              `${person().name || email()} ${projectRoleLabels[value].toLowerCase()}.`,
                            ))
                      }
                    />
                  )}
                </Show>
              </PersonRow>
            )}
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
              <li class={styles.person}>
                <span class={styles.createIcon} aria-hidden="true">
                  <Building2 />
                </span>
                <span class={styles.personText}>
                  <span class={styles.personName}>
                    Everyone in the organization
                  </span>
                  <span class={styles.personEmail}>
                    Owners and admins can always edit
                  </span>
                </span>
                <Show
                  when={info().canManage}
                  fallback={
                    <span class={styles.roleText}>
                      {organization().role
                        ? projectRoleLabels[organization().role!]
                        : "No access"}
                    </span>
                  }
                >
                  <RoleSelect
                    label="Default organization access"
                    value={organization().role ?? "none"}
                    choices={roleOrNone}
                    disabled={pending()}
                    onChange={(value) =>
                      void run(
                        [
                          {
                            kind: "organization",
                            projectId: props.projectId,
                            role: isRole(value) ? value : null,
                          },
                        ],
                        "Organization access updated.",
                      )
                    }
                  />
                </Show>
              </li>
              <For each={organization().teams} keyed={(team) => team.id}>
                {(team) => (
                  <li class={styles.person}>
                    <PersonAvatar id={team().id} name={team().name} />
                    <span class={styles.personText}>
                      <span class={styles.personName}>{team().name}</span>
                      <span class={styles.personEmail}>Team</span>
                    </span>
                    <Show
                      when={info().canManage}
                      fallback={
                        <span class={styles.roleText}>
                          {projectRoleLabels[team().role!] ?? "No access"}
                        </span>
                      }
                    >
                      <RoleSelect
                        label={`Access for ${team().name}`}
                        value={team().role ?? "none"}
                        choices={roleOrNone}
                        disabled={pending()}
                        onChange={(value) =>
                          void run(
                            [
                              isRole(value)
                                ? {
                                    kind: "grant-team",
                                    projectId: props.projectId,
                                    teamId: team().id,
                                    role: value,
                                  }
                                : {
                                    kind: "revoke-team",
                                    projectId: props.projectId,
                                    teamId: team().id,
                                  },
                            ],
                            `${team().name} updated.`,
                          )
                        }
                      />
                    </Show>
                  </li>
                )}
              </For>
            </ul>
            <Show when={info().canManage && organization().members.length}>
              <Collapsible class={styles.transfer}>
                <CollapsibleTrigger class={styles.transferTrigger}>
                  Transfer ownership
                </CollapsibleTrigger>
                <CollapsiblePanel class={styles.transferPanel}>
                  <p class={styles.hint}>
                    Moves the project to a member’s personal projects.
                    Organization access ends.
                  </p>
                  <div class={styles.inviteActions}>
                    <Select
                      value={transferTo() ?? null}
                      items={organization().members.map((member) => ({
                        value: member.id,
                        label: member.name || member.email || member.id,
                      }))}
                      onValueChange={(value) =>
                        setTransferTo(value ?? undefined)
                      }
                    >
                      <SelectTrigger
                        aria-label="New owner"
                        class={[styles.roleTrigger, "flex-1"]}
                      >
                        <SelectValue placeholder="Choose a member" />
                      </SelectTrigger>
                      <SelectContent class={styles.roleMenu}>
                        <For
                          each={organization().members}
                          keyed={(member) => member.id}
                        >
                          {(member) => (
                            <SelectItem value={member().id}>
                              <SelectItemText>
                                {member().name || member().email}
                              </SelectItemText>
                              <SelectItemIndicator />
                            </SelectItem>
                          )}
                        </For>
                      </SelectContent>
                    </Select>
                    <AlertDialog>
                      <AlertDialogTrigger
                        render={(trigger) => (
                          <Button
                            {...trigger}
                            variant="outline"
                            size="sm"
                            disabled={!transferTo() || pending()}
                          >
                            Transfer…
                          </Button>
                        )}
                      />
                      <AlertDialogBackdrop />
                      <AlertDialogContent class={styles.confirm}>
                        <AlertDialogTitle>
                          Transfer this project to {transferName()}?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          It moves to their personal projects, and{" "}
                          {organization().name} loses access.
                        </AlertDialogDescription>
                        <div class={styles.inviteActions}>
                          <AlertDialogClose>Cancel</AlertDialogClose>
                          <AlertDialogClose
                            data-variant="solid"
                            value="confirm"
                            data-agent-confirm={`Makes ${transferName()} the owner of this project`}
                            onClick={() => {
                              const userId = transferTo();
                              if (userId)
                                void run(
                                  [
                                    {
                                      kind: "transfer",
                                      projectId: props.projectId,
                                      userId,
                                    },
                                  ],
                                  "Project transferred.",
                                );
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
            </Show>
          </section>
        )}
      </Show>
    </>
  );
}

type SessionLink = { id: string; url: string };

function LinkSection(props: {
  projectId: string;
  onStatus: (message: string) => void;
}) {
  const data = createMemo(() => loadLinks(props.projectId));
  const [role, setRole] = createSignal<ProjectRole>("viewer");
  const [made, setMade] = createSignal<
    Partial<Record<ProjectRole, SessionLink>>
  >({});
  const [copied, setCopied] = createSignal(false);
  const [pending, setPending] = createSignal(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  const current = () => {
    const link = made()[role()];
    return link && data()?.links.some((item) => item.id === link.id)
      ? link
      : undefined;
  };

  async function create(recipientEmail?: string) {
    const created = await addShareLink({
      projectId: props.projectId,
      role: role(),
      ...(recipientEmail ? { recipientEmail } : {}),
    });
    const link = {
      id: created.id,
      url: new URL(created.path, window.location.origin).href,
    };
    setMade((links) => ({ ...links, [role()]: link }));
    await revalidate("project-share-links");
    return link;
  }

  async function copy() {
    if (pending()) return;
    setPending(true);
    try {
      const link = current() ?? (await create());
      try {
        await navigator.clipboard.writeText(link.url);
        setCopied(true);
        clearTimeout(copiedTimer);
        copiedTimer = setTimeout(() => setCopied(false), 2000);
        props.onStatus("Link copied.");
      } catch {
        props.onStatus("Link ready. Copy it from the field below.");
      }
    } catch {
      props.onStatus("Could not create a link. Try again.");
    } finally {
      setPending(false);
    }
  }

  async function revoke(id: string) {
    if (pending()) return;
    setPending(true);
    try {
      await removeShareLink(props.projectId, id);
      setMade((links) =>
        Object.fromEntries(
          Object.entries(links).filter(([, link]) => link?.id !== id),
        ),
      );
      await revalidate("project-share-links");
      props.onStatus(
        "Link revoked. People who used it keep any access it gave.",
      );
    } catch {
      props.onStatus("Could not revoke the link. Try again.");
    } finally {
      setPending(false);
    }
  }

  const numbered = () => {
    const counts: Partial<Record<ProjectRole, number>> = {};
    return (data()?.links ?? []).map((link) => {
      counts[link.role] = (counts[link.role] ?? 0) + 1;
      const kind = projectRoleLinkTitles[link.role];
      return { ...link, label: `${kind} link ${counts[link.role]}` };
    });
  };

  return (
    <Show
      when={data()?.canManage}
      fallback={
        <p class={styles.hint}>Ask a project manager for an invite link.</p>
      }
    >
      <section class={styles.section} aria-labelledby="share-link">
        <h3 id="share-link" class={styles.heading}>
          Invite link
        </h3>
        <div class={styles.person}>
          <span class={styles.createIcon} aria-hidden="true">
            <Link2 />
          </span>
          <span class={styles.personText}>
            <span class={styles.personName}>Anyone with the link</span>
            <span class={styles.personEmail}>
              {role() === "viewer"
                ? "Opens without an account"
                : "Asks people to sign in first"}
            </span>
          </span>
          <RoleSelect
            label="Link access"
            value={role()}
            choices={roles}
            onChange={(value) => {
              if (isRole(value)) setRole(value);
            }}
          />
          <Button
            variant="outline"
            size="sm"
            class={styles.copy}
            disabled={pending()}
            data-copied={copied() ? "" : undefined}
            onClick={() => void copy()}
          >
            <Show when={copied()} fallback={<Link2 aria-hidden="true" />}>
              <Check aria-hidden="true" />
            </Show>
            {copied() ? "Copied" : "Copy link"}
          </Button>
        </div>
        <Show when={current()}>
          {(link) => (
            <Input
              readonly
              aria-label="New share link"
              class={styles.linkField}
              value={link().url}
              onFocus={(event) => event.currentTarget.select()}
            />
          )}
        </Show>
        <form
          class={styles.inviteActions}
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const email = String(new FormData(form).get("email") ?? "").trim();
            if (!email || pending()) return;
            setPending(true);
            void create(email)
              .then(() => {
                form.reset();
                props.onStatus(
                  `Sent a ${projectRoleVerbs[role()]} link to ${email}.`,
                );
              })
              .catch(() =>
                props.onStatus("Could not send the link. Try again."),
              )
              .finally(() => setPending(false));
          }}
        >
          <Field class="min-w-0 flex-1">
            <FieldLabel class="sr-only">Email the link</FieldLabel>
            <Input
              name="email"
              type="email"
              placeholder="Email the link to someone"
              class={styles.linkField}
            />
          </Field>
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={pending()}
          >
            Send link
          </Button>
        </form>
        <Show when={numbered().length > 0}>
          <ul class={styles.links} aria-label="Active links">
            <For each={numbered()} keyed={(link) => link.id}>
              {(link) => (
                <li class={styles.linkRow}>
                  <span>{link().label}</span>
                  <Show
                    when={Object.values(made()).some(
                      (item) => item?.id === link().id,
                    )}
                  >
                    <span class={styles.personEmail}>Created just now</span>
                  </Show>
                  <Button
                    variant="ghost"
                    size="xs"
                    class="ms-auto"
                    disabled={pending()}
                    aria-label={`Revoke ${link().label}`}
                    data-agent-confirm={`Turns off ${link().label.toLowerCase()} for everyone who has it`}
                    onClick={() => void revoke(link().id)}
                  >
                    Revoke
                  </Button>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </section>
    </Show>
  );
}

export function ShareDialog(props: { projectId: string }) {
  const [open, setOpen] = createSignal(false);
  const [status, setStatus] = createSignal("");
  const prefetch = () => {
    void loadProjectAccess(props.projectId);
    void loadLinks(props.projectId);
  };

  return (
    <Dialog
      open={open()}
      onOpenChange={(value) => {
        setOpen(value);
        if (!value) setStatus("");
      }}
    >
      <DialogTrigger
        aria-label="Share"
        title="Share"
        onPointerEnter={prefetch}
        onFocus={prefetch}
      >
        <Share aria-hidden="true" />
        <span class="hidden sm:inline">Share</span>
      </DialogTrigger>
      <DialogBackdrop />
      <DialogContent
        class={styles.dialog}
        initialFocus={() =>
          document.querySelector<HTMLElement>(
            `.${styles.dialog} [data-slot="combobox-input"]`,
          ) ?? null
        }
      >
        <header class={styles.header}>
          <div class="grid gap-0.5">
            <DialogTitle class={styles.title}>Share this project</DialogTitle>
            <DialogDescription class={styles.description}>
              Invite people by email, or send a link.
            </DialogDescription>
          </div>
          <DialogClose aria-label="Close" class={styles.close}>
            <X aria-hidden="true" />
          </DialogClose>
        </header>
        <div class={styles.body}>
          <Show when={open()}>
            <Loading fallback={<p class={styles.hint}>Loading people…</p>}>
              <AccessSection projectId={props.projectId} onStatus={setStatus} />
            </Loading>
            <Loading fallback={<p class={styles.hint}>Loading links…</p>}>
              <LinkSection projectId={props.projectId} onStatus={setStatus} />
            </Loading>
          </Show>
        </div>
        <p class={styles.status} role="status">
          {status()}
        </p>
      </DialogContent>
    </Dialog>
  );
}
