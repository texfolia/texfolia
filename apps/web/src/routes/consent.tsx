import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import * as v from "valibot";

import { authClient } from "#lib/auth-client.ts";
import { LoadingScreen } from "#lib/components/loading-screen.tsx";
import * as Alert from "#lib/components/ui/alert.tsx";
import { Button } from "#lib/components/ui/button.tsx";
import * as Card from "#lib/components/ui/card.tsx";
import { requireSignIn } from "#lib/require-sign-in.ts";

const text = v.optional(v.fallback(v.string(), ""));

export const Route = createFileRoute("/consent")({
  ssr: "data-only",
  validateSearch: v.object({ client_name: text, client_id: text, scope: text }),
  beforeLoad: requireSignIn,
  head: () => ({ meta: [{ title: "Authorize application | Texfolia" }] }),
  pendingComponent: LoadingScreen,
  component: ConsentPage,
});

function ConsentPage() {
  const search = Route.useSearch();
  const clientName = search.client_name || search.client_id || "External App";
  const scope = search.scope || "openid";
  const scopes = scope.split(/\s+/);
  const canLimitWrite =
    scopes.includes("mcp:read") && scopes.includes("mcp:write");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function respond(answer: { accept: boolean; scope?: string }) {
    setBusy(true);
    setError(false);
    try {
      // The answer sends the browser back to the application.
      const { error } = await authClient.oauth2.consent(answer);
      if (!error) return;
    } catch {
      // The request itself failed, which reads the same to the person.
    }
    setError(true);
    setBusy(false);
  }

  return (
    <main className="bg-background text-foreground flex min-h-dvh items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <Card.Root>
          <Card.Header>
            <div className="flex flex-col gap-1">
              <Card.Title>Authorize {clientName}</Card.Title>
              <Card.Description>
                This application is requesting access to your Texfolia account.
              </Card.Description>
            </div>
          </Card.Header>
          <Card.Content>
            <div className="flex flex-col gap-3.5">
              <p className="text-muted-foreground text-xs">
                Requested scopes:{" "}
                <code className="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono">
                  {scope}
                </code>
              </p>
              <Alert.ErrorSlot>
                {error && "Could not complete authorization."}
              </Alert.ErrorSlot>
            </div>
          </Card.Content>
          <Card.Footer>
            <div className="flex w-full justify-end gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => respond({ accept: false })}
              >
                Deny
              </Button>
              {canLimitWrite && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    respond({
                      accept: true,
                      scope: scopes
                        .filter((one) => one !== "mcp:write")
                        .join(" "),
                    })
                  }
                >
                  Allow read only
                </Button>
              )}
              <Button
                size="sm"
                loading={busy}
                onClick={() => respond({ accept: true })}
              >
                Allow
              </Button>
            </div>
          </Card.Footer>
        </Card.Root>
      </div>
    </main>
  );
}
