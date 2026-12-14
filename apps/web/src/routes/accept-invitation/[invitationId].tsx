import { useLocation, useParams } from "@solidjs/router";
import { useHead } from "@solidjs/web";
import { createMemo, createSignal, Show } from "solid-js";

import { Button } from "#/components/ui/button";
import { authClient } from "#/lib/auth/client";
import { loadInvitation } from "#/lib/auth/flows";

export default function Invitation() {
  useHead({
    tag: "title",
    props: { children: "Organization invitation | Texfolia" },
  });
  const location = useLocation();
  const params = useParams();
  const invitation = createMemo(() =>
    params.invitationId ? loadInvitation(params.invitationId) : null,
  );
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal("");

  async function accept() {
    const details = invitation();
    if (!details || pending()) return;
    setPending(true);
    setError("");
    try {
      const result = await authClient.organization.acceptInvitation({
        invitationId: details.id,
      });
      if (result.error)
        setError(result.error.message ?? "Could not accept the invitation.");
      else window.location.assign("/projects");
    } catch {
      setError("Could not accept the invitation. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main class="mx-auto max-w-lg px-6 py-12">
      <Show
        when={invitation()}
        fallback={
          <>
            <h1 class="text-2xl font-semibold">Invitation unavailable</h1>
            <p class="text-muted-foreground my-3">
              Sign in with the email address that received the invitation.
            </p>
            <a
              class="underline"
              href={`/login?${new URLSearchParams({ redirectTo: location.pathname })}`}
            >
              Sign in with another account
            </a>
          </>
        }
      >
        {(details) => (
          <>
            <h1 class="text-2xl font-semibold">
              Join {details().organizationName}
            </h1>
            <p class="text-muted-foreground mt-3">
              {details().inviterEmail} invited {details().email} to join with
              the {details().role} role.
            </p>
            <Button
              variant="outline"
              class="primary mt-5"
              onClick={accept}
              disabled={pending()}
            >
              Accept invitation
            </Button>
            <Show when={error()}>
              {(message) => (
                <p class="mt-2 text-sm" role="alert">
                  {message()}
                </p>
              )}
            </Show>
          </>
        )}
      </Show>
    </main>
  );
}
