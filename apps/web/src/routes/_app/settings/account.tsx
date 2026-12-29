import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import type { FormEvent } from "react";

import { authClient, authData } from "#lib/auth-client.ts";
import {
  SettingsItem,
  SettingsPage,
  SettingsSection,
} from "#lib/components/settings/settings-ui.tsx";
import * as AlertDialog from "#lib/components/ui/alert-dialog.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Field from "#lib/components/ui/field.tsx";
import { Input } from "#lib/components/ui/input.tsx";
import { viewerQuery } from "#lib/settings/viewer.functions.ts";

export const Route = createFileRoute("/_app/settings/account")({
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
          <Field.Root>
            <Field.Label>Display name</Field.Label>
            <Input name="name" defaultValue={user.name} required />
          </Field.Root>
          <Field.Root>
            <Field.Label>Current email</Field.Label>
            <Input value={user.email} readOnly />
          </Field.Root>
          <div className="flex items-start gap-3">
            <Button type="submit" size="sm" loading={rename.isPending}>
              Save profile
            </Button>
            <Alert.Message variant="error">
              {rename.error?.message}
            </Alert.Message>
            <Alert.Message variant="success">
              {rename.isSuccess && "Profile saved."}
            </Alert.Message>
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
          <Field.Root>
            <Field.Label>New email address</Field.Label>
            <Input
              name="email"
              type="email"
              placeholder="new@university.edu"
              required
            />
          </Field.Root>
          <div className="flex items-start gap-3">
            <Button
              variant="outline"
              size="sm"
              type="submit"
              loading={changeEmail.isPending}
            >
              Send confirmation
            </Button>
            <Alert.Message variant="error">
              {changeEmail.error?.message}
            </Alert.Message>
            <Alert.Message variant="info">
              {changeEmail.isSuccess &&
                "Confirmation link sent to your current email."}
            </Alert.Message>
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
            size="sm"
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
          <AlertDialog.Root>
            <AlertDialog.Trigger
              render={
                <Button variant="destructive" size="sm">
                  Delete account
                </Button>
              }
            />
            <AlertDialog.Backdrop />
            <AlertDialog.Content>
              <AlertDialog.Header>
                <AlertDialog.Title>Confirm account deletion</AlertDialog.Title>
                <AlertDialog.Description>
                  We will send a confirmation link to {user.email}.
                </AlertDialog.Description>
              </AlertDialog.Header>
              <AlertDialog.Footer>
                <AlertDialog.Close
                  render={
                    <Button variant="outline" size="sm">
                      Cancel
                    </Button>
                  }
                />
                <AlertDialog.Close
                  render={
                    <Button
                      variant="destructive"
                      size="sm"
                      data-agent-confirm="Starts deleting the account"
                      onClick={() => deleteAccount.mutate()}
                    >
                      Send deletion link
                    </Button>
                  }
                />
              </AlertDialog.Footer>
            </AlertDialog.Content>
          </AlertDialog.Root>
        </SettingsItem>
        {!deleteAccount.isIdle && !deleteAccount.isPending && (
          <div className="px-5 pb-4">
            <Alert.Notice variant={deleteAccount.isError ? "error" : "info"}>
              {deleteAccount.error?.message ??
                "Deletion confirmation email sent. Follow the link to complete removal."}
            </Alert.Notice>
          </div>
        )}
      </SettingsSection>
    </SettingsPage>
  );
}
