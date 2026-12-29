import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { authClient } from "#lib/auth-client.ts";
import { LoadingScreen } from "#lib/components/loading-screen.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Card from "#lib/components/ui/card.tsx";
import { requireSignIn } from "#lib/require-sign-in.ts";

export const Route = createFileRoute("/accept-invitation/$invitationId")({
  ssr: "data-only",
  beforeLoad: requireSignIn,
  head: () => ({ meta: [{ title: "Accept invitation | Texfolia" }] }),
  pendingComponent: LoadingScreen,
  component: InvitationPage,
});

function InvitationPage() {
  const { invitationId } = Route.useParams();
  const navigate = Route.useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function accept() {
    setBusy(true);
    setError("");
    const { error } = await authClient.organization.acceptInvitation({
      invitationId,
    });
    if (!error) return navigate({ to: "/projects" });
    setError(error.message || "Could not accept invitation.");
    setBusy(false);
  }

  return (
    <main className="bg-background text-foreground flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <Card.Root>
          <Card.Header>
            <div className="flex flex-col gap-1">
              <Card.Title>Organization invitation</Card.Title>
              <Card.Description>
                Accept this invitation to collaborate with your team on
                Texfolia.
              </Card.Description>
            </div>
          </Card.Header>
          <Card.Content>
            <div className="flex flex-col gap-1">
              <Alert.ErrorSlot>{error}</Alert.ErrorSlot>
              <Button
                size="lg"
                loading={busy}
                onClick={accept}
                className="w-full"
              >
                Accept invitation
              </Button>
            </div>
          </Card.Content>
        </Card.Root>
      </div>
    </main>
  );
}
