import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import * as v from "valibot";

import { ErrorSlot } from "#components/message.tsx";
import { Button } from "#components/ui/button.tsx";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "#components/ui/card.tsx";
import { authClient } from "#lib/auth-client.ts";
import { requireSignIn } from "#lib/require-sign-in.ts";

const text = v.optional(v.fallback(v.string(), ""));

export const Route = createFileRoute("/consent")({
  validateSearch: v.object({ client_name: text, client_id: text, scope: text }),
  beforeLoad: requireSignIn,
  head: () => ({ meta: [{ title: "Authorize application | Texfolia" }] }),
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
        <Card>
          <CardHeader>
            <div className="flex flex-col gap-1">
              <CardTitle>
                <h2>Authorize {clientName}</h2>
              </CardTitle>
              <CardDescription>
                This application is requesting access to your Texfolia account.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-3.5">
              <p className="text-muted-foreground text-xs">
                Requested scopes:{" "}
                <code className="bg-muted text-foreground rounded px-1.5 py-0.5 font-mono">
                  {scope}
                </code>
              </p>
              <ErrorSlot>
                {error && "Could not complete authorization."}
              </ErrorSlot>
            </div>
          </CardContent>
          <CardFooter>
            <div className="flex w-full justify-end gap-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => respond({ accept: false })}
              >
                Deny
              </Button>
              {canLimitWrite && (
                <Button
                  variant="outline"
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
              <Button loading={busy} onClick={() => respond({ accept: true })}>
                Allow
              </Button>
            </div>
          </CardFooter>
        </Card>
      </div>
    </main>
  );
}
