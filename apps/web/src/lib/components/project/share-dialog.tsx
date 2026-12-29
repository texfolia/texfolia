import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Link2, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import * as Alert from "#lib/components/ui/alert.tsx";
import { Badge } from "#lib/components/ui/badge.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import { ConfirmDialog } from "#lib/components/ui/confirm-dialog.tsx";
import * as Dialog from "#lib/components/ui/dialog.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { OptionSelect, optionsOf } from "#lib/components/ui/option-select.tsx";
import {
  changeSharing,
  createShareLink,
  projectSharingQuery,
} from "#lib/projects/sharing.functions.ts";
import {
  useProject,
  useWorkspace,
  useWorkspaceState,
} from "#lib/projects/workspace-context.ts";
import { requestErrorMessage } from "#lib/request-error.ts";

import styles from "./project-panels.module.css";

const roles = { editor: "Editor", reviewer: "Reviewer", viewer: "Viewer" };
const linkLabels = { editor: "Edit", reviewer: "Review", viewer: "View" };
const roleOptions = optionsOf(roles);
type Role = keyof typeof roles;

export function ShareDialog() {
  const workspace = useWorkspace();
  const open = useWorkspaceState((state) => state.shareDialogOpen);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => workspace.update({ shareDialogOpen: next })}
    >
      <Dialog.Backdrop />
      <Dialog.Content width="32rem">
        <Dialog.Header>
          <Dialog.Title>Share this project</Dialog.Title>
          <Dialog.Description>
            Invite people by email, or send a link.
          </Dialog.Description>
        </Dialog.Header>
        <Dialog.Body>
          <Sharing />
        </Dialog.Body>
        <Dialog.Close aria-label="Close" />
      </Dialog.Content>
    </Dialog.Root>
  );
}

type SharingChange =
  | { action: "add"; email: string; role: Role }
  | { action: "remove"; userId: string }
  | { action: "revoke-link"; linkId: string };

function Sharing() {
  const { projectId } = useWorkspace();
  const canManage = useProject((project) => project.canManage);
  const queryClient = useQueryClient();
  const query = projectSharingQuery(projectId);
  const { data: sharing, error: loadError } = useQuery(query);
  const refresh = () => queryClient.invalidateQueries(query);

  const change = useMutation({
    mutationFn: (data: SharingChange) =>
      changeSharing({ data: { projectId, ...data } }),
    onSuccess: refresh,
  });
  const link = useMutation({
    mutationFn: (role: Role) => createShareLink({ data: { projectId, role } }),
    onSuccess: async (url) => {
      // Where copying is not allowed, the link still shows below.
      await navigator.clipboard.writeText(url).catch(() => {});
      await refresh();
    },
  });
  const error = change.error ?? link.error ?? loadError;

  return (
    <div className="flex flex-col gap-4">
      {canManage && (
        <InviteForm
          onInvite={(email, role) =>
            change.mutateAsync({ action: "add", email, role })
          }
        />
      )}

      <div className={styles.stack}>
        <h3 className={styles.panelTitle}>People with access</h3>
        {/* Three rows tall, however many people there are and before they load. */}
        <div className="divide-border h-40 divide-y overflow-y-auto rounded-lg border">
          {sharing?.owners.map(({ id, name, email }) => (
            <Person key={id} name={name} email={email}>
              <Badge variant="secondary" size="sm">
                Owner
              </Badge>
            </Person>
          ))}
          {sharing?.collaborators.map(
            ({ id, name, email, role, shareLinkId }) => (
              <Person key={`${id} ${shareLinkId}`} name={name} email={email}>
                {canManage && !shareLinkId ? (
                  <OptionSelect
                    size="sm"
                    aria-label={`Role for ${name || email}`}
                    options={roleOptions}
                    value={role as Role}
                    onValueChange={(role) =>
                      change.mutate({ action: "add", email, role })
                    }
                    disabled={change.isPending}
                  />
                ) : (
                  // Someone who joined with a link has the role of that link.
                  <Badge variant="outline" size="sm">
                    {shareLinkId ? `${role} by link` : role}
                  </Badge>
                )}
                {canManage && (
                  <RemovePerson
                    name={name || email}
                    onRemove={() =>
                      change.mutate({ action: "remove", userId: id })
                    }
                  />
                )}
              </Person>
            ),
          )}
          {sharing && !sharing.collaborators.length && (
            <div className="text-muted-foreground px-3 py-2 text-xs">
              Only you can open this project.
            </div>
          )}
          {!sharing && !loadError && (
            <div
              className="text-muted-foreground px-3 py-2 text-xs"
              role="status"
            >
              Loading…
            </div>
          )}
        </div>
      </div>

      <div className={styles.stack}>
        <h3 className={styles.panelTitle}>Anyone with the link</h3>
        {canManage ? (
          <>
            <LinkForm
              onCreate={(role) => {
                change.reset();
                link.mutate(role);
              }}
            />
            {Boolean(sharing?.links.length) && (
              <div className={styles.stackTight}>
                {sharing?.links.map(({ id, role }, index) => {
                  const label = `${linkLabels[role]} link ${index + 1}`;
                  return (
                    <ShareLink
                      key={id}
                      label={label}
                      onRevoke={() => {
                        link.reset();
                        change.mutate({ action: "revoke-link", linkId: id });
                      }}
                    />
                  );
                })}
              </div>
            )}
            {link.data && <NewLink key={link.data} url={link.data} />}
          </>
        ) : (
          <p className={styles.muted}>
            Ask a project manager for an invite link.
          </p>
        )}
      </div>

      {error && (
        <p className="text-destructive text-xs" role="alert">
          {requestErrorMessage(error, "Could not update sharing")}
        </p>
      )}
    </div>
  );
}

function Person({
  name,
  email,
  children,
}: {
  name: string;
  email: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2 text-[0.8125rem]">
      <div className={styles.truncate}>
        <div className="font-medium">{name}</div>
        <div className={styles.tabular}>{email}</div>
      </div>
      <div className="flex items-center gap-1.5">{children}</div>
    </div>
  );
}

function RemovePerson({
  name,
  onRemove,
}: {
  name: string;
  onRemove: () => void;
}) {
  const [isRemoving, setIsRemoving] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        aria-label={`Remove ${name}`}
        onClick={() => setIsRemoving(true)}
      >
        <Trash2 aria-hidden="true" />
      </Button>
      <ConfirmDialog
        open={isRemoving}
        onOpenChange={setIsRemoving}
        title={`Remove ${name} from this project?`}
        description="They lose the access given here right away, even while they edit. Their edits and comments stay."
        action="Remove person"
        onConfirm={onRemove}
      />
    </>
  );
}

function ShareLink({
  label,
  onRevoke,
}: {
  label: string;
  onRevoke: () => void;
}) {
  const [isRevoking, setIsRevoking] = useState(false);
  return (
    <div className="flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[0.8125rem]">
      <span className={styles.truncate}>{label}</span>
      <Button
        type="button"
        size="xs"
        variant="ghost"
        aria-label={`Revoke ${label}`}
        onClick={() => setIsRevoking(true)}
      >
        Revoke
      </Button>
      <ConfirmDialog
        open={isRevoking}
        onOpenChange={setIsRevoking}
        title={`Revoke ${label}?`}
        description="It stops working for good, and everyone who joined with it loses access."
        action="Revoke link"
        onConfirm={onRevoke}
      />
    </div>
  );
}

function InviteForm({
  onInvite,
}: {
  onInvite: (email: string, role: Role) => Promise<unknown>;
}) {
  const [role, setRole] = useState<Role>("editor");
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const email = String(new FormData(form).get("email"));
        // The dialog shows why an invitation failed.
        void onInvite(email, role).then(
          () => form.reset(),
          () => {},
        );
      }}
    >
      <Input
        type="email"
        name="email"
        size="sm"
        required
        placeholder="Add people by email"
        aria-label="Collaborator email"
        className="min-w-0 flex-1"
      />
      <OptionSelect
        size="sm"
        aria-label="Collaborator role"
        options={roleOptions}
        value={role}
        onValueChange={setRole}
      />
      <Button type="submit" size="sm">
        Invite
      </Button>
    </form>
  );
}

function LinkForm({ onCreate }: { onCreate: (role: Role) => void }) {
  const [role, setRole] = useState<Role>("viewer");
  return (
    <form
      className="flex items-center gap-2 rounded-lg border px-3 py-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        onCreate(role);
      }}
    >
      <Link2 size={15} aria-hidden="true" />
      <div className={styles.truncate}>
        <div className="text-[0.8125rem] font-medium">Create share link</div>
        <div className={styles.tabular}>
          {role === "viewer"
            ? "Opens without an account"
            : "Asks people to sign in first"}
        </div>
      </div>
      <OptionSelect
        size="sm"
        aria-label="Share link role"
        options={roleOptions}
        value={role}
        onValueChange={setRole}
      />
      <Button type="submit" size="sm" variant="outline">
        Copy link
      </Button>
    </form>
  );
}

function NewLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const reset = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(reset);
  }, [copied]);

  return (
    <Alert.Root variant="success">
      <Alert.Title>Share link created</Alert.Title>
      <Alert.Description>
        <div className="mt-1.5 flex items-center gap-2">
          <Input
            size="sm"
            readOnly
            aria-label="New share link"
            value={url}
            className="min-w-0 flex-1"
          />
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() =>
              void navigator.clipboard.writeText(url).then(
                () => setCopied(true),
                () => {},
              )
            }
          >
            {copied ? (
              <Check aria-hidden="true" />
            ) : (
              <Link2 aria-hidden="true" />
            )}
            <span>{copied ? "Copied" : "Copy"}</span>
          </Button>
        </div>
      </Alert.Description>
    </Alert.Root>
  );
}
