import { Building2, Mail, X } from "@lucide/solid";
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
import { createSignal, For, onSettled, Show } from "solid-js";

import { Button } from "~/components/ui/button";
import { PersonAvatar } from "~/components/ui/person-avatar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import {
  type ProjectRole,
  projectRoleLabels,
  projectRoles,
} from "~/lib/projects/roles";

import styles from "./share-dialog.module.css";

type Choice = { value: string; label: string };

export const roles: Choice[] = projectRoles.map((value) => ({
  value,
  label: projectRoleLabels[value],
}));
export const roleOrNone: Choice[] = [
  { value: "none", label: "No access" },
  ...roles,
];
export const isRole = (value: string): value is ProjectRole =>
  (projectRoles as readonly string[]).includes(value);

const emailPattern = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const separators = /[\s,;]+/;

export function ShareSelect(props: {
  label: string;
  value: string | null;
  placeholder?: string;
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
      <SelectTrigger
        aria-label={props.label}
        class={[styles.roleTrigger, props.placeholder && "flex-1"]}
      >
        <SelectValue placeholder={props.placeholder} />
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

export function Identity(props: {
  id?: string;
  name: string;
  detail?: string | null;
}) {
  return (
    <>
      <Show
        when={props.id}
        fallback={
          <span class={styles.createIcon} aria-hidden="true">
            <Building2 />
          </span>
        }
      >
        {(id) => (
          <PersonAvatar id={id()} name={props.name || props.detail || "?"} />
        )}
      </Show>
      <span class={styles.personText}>
        <span class={styles.personName}>
          {props.name || props.detail || "Unnamed"}
        </span>
        <Show when={props.name && props.detail}>
          <span class={styles.personEmail}>{props.detail}</span>
        </Show>
      </span>
    </>
  );
}

export function InviteField(props: {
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
    setInvitees((current) => [...new Set([...current, ...emails])]);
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
      class="grid gap-2"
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
          const last = parts.pop();
          const complete = parts.map((part) => part.toLowerCase());
          const emails = complete.filter((part) => emailPattern.test(part));
          if (!emails.length) {
            setQuery(next);
            return;
          }
          add(emails);
          setQuery(
            [...complete.filter((part) => !emailPattern.test(part)), last]
              .filter(Boolean)
              .join(" "),
          );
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
        <ComboboxContent class="max-h-72 w-(--anchor-width) p-1">
          <ComboboxList>
            <For each={props.suggestions} keyed={(person) => person.email}>
              {(person) => (
                <ComboboxItem
                  value={person().email}
                  label={`${person().name} ${person().email}`}
                  class={styles.suggestion}
                >
                  <Identity
                    id={person().id}
                    name={person().name}
                    detail={person().email}
                  />{" "}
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
                    <span
                      class={
                        state.error ? styles.createError : styles.personEmail
                      }
                    >
                      {state.error instanceof Error
                        ? state.error.message
                        : emailPattern.test(state.query.trim())
                          ? "Press Enter to add"
                          : "Keep typing a full email address"}
                    </span>
                  </span>
                </>
              )}
            </ComboboxCreate>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <Show when={invitees().length > 0}>
        <div class={styles.inviteActions}>
          <ShareSelect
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
