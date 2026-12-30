import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { ErrorSlot } from "#components/message.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "#components/ui/card.tsx";
import { authClient } from "#lib/auth-client.ts";
import { requireSignIn } from "#lib/require-sign-in.ts";

export const Route = createFileRoute("/accept-invitation/$invitationId")({
  beforeLoad: requireSignIn,
  head: () => ({ meta: [{ title: "Accept invitation | Texfolia" }] }),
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
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-1">
              <CardTitle>
                <h2>Organization invitation</h2>
              </CardTitle>
              <CardDescription>
                Accept this invitation to collaborate with your team on
                Texfolia.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-1">
              <ErrorSlot>{error}</ErrorSlot>
              <Button
                size="lg"
                loading={busy}
                onClick={accept}
                className="w-full"
              >
                Accept invitation
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
