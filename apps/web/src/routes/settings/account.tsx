import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import type { FormEvent } from "react";

import { Message, Notice } from "#components/message.tsx";
import {
  SettingsItem,
  SettingsPage,
  SettingsSection,
} from "#components/settings/settings-ui.tsx";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "#components/ui/alert-dialog.tsx";
import { Button } from "#components/ui/button.tsx";
import { Field, FieldLabel } from "#components/ui/field.tsx";
import { Input } from "#components/ui/input.tsx";
import { authClient, authData } from "#lib/auth-client.ts";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";

export const Route = createFileRoute("/settings/account")({
  head: () => ({ meta: [{ title: "Account | Texfolia" }] }),
  component: AccountPage,
});

const fieldOf = (event: FormEvent<HTMLFormElement>, name: string) => {
  event.preventDefault();
  return String(new FormData(event.currentTarget).get(name)).trim();
};

function AccountPage() {
  const { user } = useSuspenseQuery(viewerQuery).data;
  const router = useRouter();
  const queryClient = useQueryClient();
  const rename = useMutation({
    mutationFn: (name: string) => authData(authClient.updateUser({ name })),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: viewerQuery.queryKey });
      await router.invalidate();
    },
  });
  const changeEmail = useMutation({
    mutationFn: (newEmail: string) =>
      authData(
        authClient.changeEmail({ newEmail, callbackURL: "/settings/account" }),
      ),
  });
  const deleteAccount = useMutation({
    mutationFn: () => authData(authClient.deleteUser({ callbackURL: "/" })),
  });
  const signOut = useMutation({
    mutationFn: () => authData(authClient.signOut()),
    onSuccess: () => window.location.assign("/login"),
  });
  if (!user) return null;

  return (
    <SettingsPage
      title="Account"
      description="Manage your profile details, email address, and session."
    >
      <SettingsSection
        title="Profile"
        description="How your name appears to collaborators."
      >
        <form
          className="flex flex-col gap-3.5"
          onSubmit={(event) => rename.mutate(fieldOf(event, "name"))}
        >
          <Field>
            <FieldLabel>Display name</FieldLabel>
            <Input name="name" defaultValue={user.name} required />
          </Field>
          <Field>
            <FieldLabel>Current email</FieldLabel>
            <Input value={user.email} readOnly />
          </Field>
          <div className="flex items-start gap-3">
            <Button type="submit" loading={rename.isPending}>
              Save profile
            </Button>
            <Message variant="error">{rename.error?.message}</Message>
            <Message variant="success">
              {rename.isSuccess && "Profile saved."}
            </Message>
          </div>
        </form>
      </SettingsSection>

      <SettingsSection
        title="Change email"
        description="We'll send a verification link to your current address."
      >
        <form
          className="flex flex-col gap-3.5"
          onSubmit={(event) => changeEmail.mutate(fieldOf(event, "email"))}
        >
          <Field>
            <FieldLabel>New email address</FieldLabel>
            <Input
              name="email"
              type="email"
              placeholder="new@university.edu"
              required
            />
          </Field>
          <div className="flex items-start gap-3">
            <Button
              variant="outline"
              type="submit"
              loading={changeEmail.isPending}
            >
              Send confirmation
            </Button>
            <Message variant="error">{changeEmail.error?.message}</Message>
            <Message variant="info">
              {changeEmail.isSuccess &&
                "Confirmation link sent to your current email."}
            </Message>
          </div>
        </form>
      </SettingsSection>

      <SettingsSection title="Session" flush>
        <SettingsItem
          title="Sign out"
          detail="Sign out of your current Texfolia session."
        >
          <Button
            variant="outline"
            loading={signOut.isPending}
            onClick={() => signOut.mutate()}
          >
            Sign out
          </Button>
        </SettingsItem>
      </SettingsSection>

      <SettingsSection title="Danger zone" flush>
        <SettingsItem
          title={<span className="text-destructive">Delete account</span>}
          detail="Permanently delete your Texfolia account and personal projects after email confirmation."
        >
          <AlertDialog>
            <AlertDialogTrigger
              render={
                <Button variant="destructive-outline">Delete account</Button>
              }
            />
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Confirm account deletion</AlertDialogTitle>
                <AlertDialogDescription>
                  We will send a confirmation link to {user.email}.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel
                  render={<Button variant="outline">Cancel</Button>}
                />
                <AlertDialogCancel
                  render={
                    <Button
                      variant="destructive"
                      data-agent-confirm="Starts deleting the account"
                      onClick={() => deleteAccount.mutate()}
                    >
                      Send deletion link
                    </Button>
                  }
                />
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </SettingsItem>
        {!deleteAccount.isIdle && !deleteAccount.isPending && (
          <div className="px-5 pb-4">
            <Notice variant={deleteAccount.isError ? "error" : "info"}>
              {deleteAccount.error?.message ??
                "Deletion confirmation email sent. Follow the link to complete removal."}
            </Notice>
          </div>
        )}
      </SettingsSection>
    </SettingsPage>
  );
}
