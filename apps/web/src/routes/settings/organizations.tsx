import { revalidate, useLocation } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/solid/alert-dialog";
import { Field, FieldLabel } from "@ui-sdk/solid/field";
import { createMemo, createSignal, For, Show } from "solid-js";

import { OrganizationMembers } from "~/components/settings/organization-members";
import { OrganizationTeams } from "~/components/settings/organization-teams";
import { SettingsFrame } from "~/components/settings/settings-frame";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  loadOrganizations,
  type Organization,
} from "~/data/settings/organizations";
import {
  handleOrgResult,
  type OrganizationActions,
  type OrganizationConfirmation,
} from "~/features/settings/organization-fields";
import { authClient } from "~/lib/auth/client";
import { isOrgAdmin, mainOrgRole } from "~/lib/auth/organization-roles";

import dashboard from "~/styles/dashboard.module.css";
import styles from "~/styles/settings.module.css";

const path = "/settings/organizations";

function ManageOrganization(props: { org: Organization; userId: string }) {
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");
  const [status, setStatus] = createSignal("");
  const [confirmation, setConfirmation] =
    createSignal<OrganizationConfirmation>();
  const manager = () => isOrgAdmin(props.org.role);
  const owner = () => mainOrgRole(props.org.role) === "owner";
  const actions: OrganizationActions = {
    get pending() {
      return pending();
    },
    async run(action) {
      if (pending()) return;
      setPending(true);
      setStatus("");
      setError("");
      try {
        await action();
        revalidate(loadOrganizations.key);
        setStatus("Organization updated.");
        setConfirmation(undefined);
      } catch (error) {
        setError(
          error instanceof Error
            ? error.message
            : "Could not update the organization.",
        );
      } finally {
        setPending(false);
      }
    },
    confirm(prompt) {
      setError("");
      setConfirmation(prompt);
    },
  };

  function exitOrganization(mode: "leave" | "delete") {
    const { id: organizationId, name } = props.org;
    const deleting = mode === "delete";
    actions.confirm({
      title: deleting ? `Delete ${name}?` : `Leave ${name}?`,
      description: deleting
        ? "This permanently deletes the organization and its projects for every member."
        : "You lose access to the organization’s projects until another member invites you.",
      label: deleting ? "Delete organization" : "Leave organization",
      typeName: deleting ? name : undefined,
      async action() {
        const result = await (deleting
          ? authClient.organization.delete({ organizationId })
          : authClient.organization.leave({ organizationId }));
        handleOrgResult(result);
        window.location.assign(path);
      },
    });
  }

  return (
    <div class={styles.stack}>
      <section class={styles.panel}>
        <h2>{props.org.name}</h2>
        <div class="flex flex-wrap gap-3 text-sm">
          <a
            class="underline"
            href={`/settings/billing?${new URLSearchParams({ organizationId: props.org.id })}`}
          >
            Organization billing
          </a>
          <Show when={manager()}>
            <a
              class="underline"
              href={`/settings/usage?${new URLSearchParams({ organizationId: props.org.id })}`}
            >
              Organization usage
            </a>
          </Show>
        </div>
        <Show when={manager()}>
          <form
            class="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const name = String(
                new FormData(event.currentTarget).get("name") ?? "",
              ).trim();
              if (!name) return;
              void actions.run(async () => {
                handleOrgResult(
                  await authClient.organization.update({
                    organizationId: props.org.id,
                    data: { name },
                  }),
                );
              });
            }}
          >
            <Field class="grid gap-1">
              <FieldLabel>Organization name</FieldLabel>
              <Input
                name="name"
                defaultValue={props.org.name}
                maxlength={100}
                required
              />
            </Field>
            <Button variant="outline" type="submit" disabled={pending()}>
              Save name
            </Button>
          </form>
        </Show>
        <p role="status">{status()}</p>
        <Show when={error() && !confirmation()}>
          <p role="alert">{error()}</p>
        </Show>
      </section>
      <OrganizationMembers
        org={props.org}
        userId={props.userId}
        actions={actions}
      />
      <OrganizationTeams org={props.org} actions={actions} />
      <div class={[styles.items, "flex flex-wrap gap-3 p-4 sm:p-5"]}>
        <Button
          variant="outline"
          disabled={pending()}
          onClick={() => exitOrganization("leave")}
        >
          Leave organization
        </Button>
        <Show when={owner()}>
          <Button
            variant="outline"
            disabled={pending()}
            onClick={() => exitOrganization("delete")}
          >
            Delete organization
          </Button>
        </Show>
      </div>
      <AlertDialog
        open={Boolean(confirmation())}
        onOpenChange={(open) => {
          if (!open && !pending()) setConfirmation(undefined);
        }}
      >
        <AlertDialogBackdrop />
        <Show when={confirmation()} keyed>
          {(prompt) => (
            <AlertDialogContent class="border-control bg-background text-foreground rounded-lg border p-5 shadow-xl">
              <AlertDialogTitle class="text-lg font-semibold">
                {prompt.title}
              </AlertDialogTitle>
              <AlertDialogDescription class="mt-2">
                {prompt.description}
              </AlertDialogDescription>
              <form
                class="mt-4 grid gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (
                    prompt.typeName &&
                    new FormData(event.currentTarget).get("confirmName") !==
                      prompt.typeName
                  ) {
                    setError("Enter the exact organization name.");
                    return;
                  }
                  void actions.run(prompt.action);
                }}
              >
                <Show when={prompt.typeName}>
                  {(name) => (
                    <Field class="grid gap-1">
                      <FieldLabel>Type {name()} to confirm</FieldLabel>
                      <Input name="confirmName" autocomplete="off" required />
                    </Field>
                  )}
                </Show>
                <Show when={error()}>
                  <p role="alert">{error()}</p>
                </Show>
                <div class="flex gap-2">
                  <AlertDialogClose disabled={pending()}>
                    Cancel
                  </AlertDialogClose>
                  <Button
                    data-agent-confirm={prompt.description}
                    type="submit"
                    disabled={pending()}
                  >
                    {prompt.label}
                  </Button>
                </div>
              </form>
            </AlertDialogContent>
          )}
        </Show>
      </AlertDialog>
    </div>
  );
}

export default function Organizations() {
  const location = useLocation();
  const data = createMemo(() =>
    loadOrganizations(
      new URLSearchParams(location.search).get("organizationId") || null,
    ),
  );
  useHead({ tag: "title", props: { children: "Organizations | Texfolia" } });
  return (
    <SettingsFrame title="Organizations">
      <nav class="flex flex-wrap gap-2" aria-label="Choose organization">
        <For each={data().organizations}>
          {(org) => (
            <a
              class={dashboard.filter}
              href={`${path}?${new URLSearchParams({ organizationId: org.id })}`}
              aria-current={data().selected?.id === org.id ? "page" : undefined}
            >
              {org.name}
            </a>
          )}
        </For>
        <a class={dashboard.filter} href="/settings/billing?plan=team">
          New organization
        </a>
      </nav>
      <Show
        when={data().selected}
        fallback={<p class={styles.panel}>You aren’t in an organization.</p>}
      >
        {(org) => <ManageOrganization org={org()} userId={data().userId} />}
      </Show>
    </SettingsFrame>
  );
}
